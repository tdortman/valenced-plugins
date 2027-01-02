import { describe, expect, it } from 'bun:test'
import { createElement, isValidElement } from 'react'
import {
	blendArgb,
	extractColourHexes,
	hexToArgb,
	hexToRgbInt,
} from '../plugins/role-colour-everywhere/js/colours'
import {
	annotateComposerUserMentions,
	applyComposerMentionColours,
	UserHighlightNodeType,
} from '../plugins/role-colour-everywhere/js/composer'
import { applyChatRoleColours } from '../plugins/role-colour-everywhere/js/rows'
import {
	paintTypingTextElement,
	paintTypingTree,
} from '../plugins/role-colour-everywhere/js/typing'
import type { ReactElement } from 'react'
import type {
	ChatRow,
	MentionNode,
} from '../plugins/role-colour-everywhere/js/rows'
import type { MemberLike } from '../plugins/role-colour-everywhere/js/types'
import type { ElementProps } from '../plugins/role-colour-everywhere/js/typing'

const membersMap: Record<string, MemberLike> = {
	'g1:u1': { colorString: '#ff0000' },
	'g1:u2': {
		colorString: '#00ff00',
		colorStrings: { primaryColor: '#00ff00', secondaryColor: '#0000ff' },
	},
	'g1:u3': {},
}

const members = {
	getMember: (guildId: string, userId: string) =>
		membersMap[`${guildId}:${userId}`],
}

const resolveGuild = (channelId?: string) =>
	channelId === 'c1' ? 'g1' : undefined

describe('RoleColourEverywhere colours', () => {
	it('produces positive 24-bit RGB ints for mention roleColor and opaque signed 32-bit ARGB for textColor', () => {
		const rgb = hexToRgbInt('#ff0000')
		expect(rgb).toBe(0xff0000)
		expect(rgb!).toBeGreaterThan(0)

		const argb = hexToArgb('#ff0000')
		expect(argb).toBe(-65536) // 0xffff0000 as signed 32-bit int
	})

	it('extracts gradient colorStrings with fallback to colorString', () => {
		expect(
			extractColourHexes(
				{ primaryColor: '#112233', secondaryColor: '#445566' },
				'#ffffff',
			),
		).toEqual(['#112233', '#445566'])
		expect(extractColourHexes(null, '#abc')).toEqual(['#aabbcc'])
	})

	it('blends ARGB colours in Oklab while preserving alpha', () => {
		const white = hexToArgb('#ffffff')!
		const red = hexToArgb('#ff0000')!
		expect(blendArgb(white, red, 0)).toBe(white)
		expect(blendArgb(white, red, 100)).toBe(red)

		const mid = blendArgb(white, red, 50)
		expect((mid >>> 24) & 0xff).toBe(0xff)
		expect(mid).not.toBe(white)
		expect(mid).not.toBe(red)
	})
})

describe('RoleColourEverywhere chat rows', () => {
	it('colours user mentions in content, replies, and embeds without mutating cached nodes', () => {
		const mentionNode: MentionNode = {
			type: 'mention',
			userId: 'u2',
			content: ['@bob'],
		}
		const roleMention: MentionNode = {
			type: 'mention',
			roleId: 'r1',
			roleColor: 0x123456,
			content: ['@mods'],
		}
		const replyMention: MentionNode = {
			type: 'mention',
			userId: 'u1',
			content: ['@alice'],
		}
		const embedMention: MentionNode = {
			type: 'mention',
			userId: 'u1',
			content: ['@alice'],
		}

		const row: ChatRow = {
			type: 1,
			message: {
				authorId: 'u1',
				channelId: 'c1',
				content: [{ type: 'text', content: 'hi ' }, mentionNode, roleMention],
				embeds: [{ description: [embedMention] }],
				referencedMessage: {
					message: {
						authorId: 'u2',
						channelId: 'c1',
						content: [replyMention],
					},
				},
			},
		}

		applyChatRoleColours(row, members, resolveGuild, {
			chatMentions: true,
			colourChatMessages: false,
			messageSaturation: 30,
		})

		// Cached AST nodes remain untouched.
		expect(mentionNode).not.toHaveProperty('roleColor')
		expect(replyMention).not.toHaveProperty('roleColor')
		expect(embedMention).not.toHaveProperty('roleColor')

		const content = row.message!.content as MentionNode[]
		expect(content[1].roleColor).toBe(0x00ff00)
		expect(content[1].color).toBe(0x00ff00)
		expect(content[1].colorString).toBe('#00ff00')
		expect(content[1].roleColors).toEqual({
			primaryColor: 0x00ff00,
			secondaryColor: 0x0000ff,
		})
		// Existing role mention is preserved verbatim.
		expect(content[2]).toBe(roleMention)

		const refContent = row.message!.referencedMessage!.message!
			.content as MentionNode[]
		expect(refContent[0].roleColor).toBe(0xff0000)

		const embedDesc = row.message!.embeds![0].description as MentionNode[]
		expect(embedDesc[0].roleColor).toBe(0xff0000)
	})

	it('tints message text without compounding and restores base colour when disabled', () => {
		const base = hexToArgb('#dcddde')!
		const message = {
			authorId: 'u1',
			channelId: 'c1',
			textColor: base,
		}
		const row: ChatRow = { type: 1, message }

		const on = {
			chatMentions: false,
			colourChatMessages: true,
			messageSaturation: 40,
		}
		applyChatRoleColours(row, members, resolveGuild, on)
		const tinted = message.textColor
		expect(tinted).not.toBe(base)

		// Running again on the same reused row must not compound the tint.
		applyChatRoleColours(row, members, resolveGuild, on)
		expect(message.textColor).toBe(tinted)

		// Disabling restores the original untinted base colour.
		applyChatRoleColours(row, members, resolveGuild, {
			...on,
			colourChatMessages: false,
		})
		expect(message.textColor).toBe(base)
	})

	it('leaves failed messages untinted', () => {
		const base = hexToArgb('#dcddde')!
		const row: ChatRow = {
			type: 1,
			message: {
				authorId: 'u1',
				channelId: 'c1',
				state: 'SEND_FAILED',
				textColor: base,
			},
		}

		applyChatRoleColours(row, members, resolveGuild, {
			chatMentions: false,
			colourChatMessages: true,
			messageSaturation: 50,
		})
		expect(row.message!.textColor).toBe(base)
	})
})

describe('RoleColourEverywhere typing indicator', () => {
	const FakeText = (props: ElementProps) => createElement('Text', props)
	const FakeView = (props: ElementProps) => createElement('View', props)

	it('colours typing user spans in stock Discord typing text', () => {
		const tree = createElement(
			FakeView,
			null,
			createElement(
				FakeText,
				null,
				createElement(FakeText, { style: { fontWeight: '600' } }, 'Alice'),
				' and ',
				createElement(FakeText, { style: { fontWeight: '600' } }, 'Bob'),
				' are typing...',
			),
		)

		const painted = paintTypingTree(
			tree,
			['#ff0000', '#00ff00'],
			new Map(),
			c => c,
			FakeText,
		) as ReactElement<ElementProps>

		const textEl = painted.props.children as ReactElement<ElementProps>
		const spans = textEl.props.children as Array<
			ReactElement<ElementProps> | string
		>
		expect((spans[0] as ReactElement<ElementProps>).props.style).toEqual([
			{ fontWeight: '600' },
			{ color: '#ff0000' },
		])
		expect((spans[2] as ReactElement<ElementProps>).props.style).toEqual([
			{ fontWeight: '600' },
			{ color: '#00ff00' },
		])
	})

	it('interoperates with better-typing-indicators TypingText wrapper', () => {
		const TypingText = (props: ElementProps) =>
			createElement('TypingText', props)
		const innerText = createElement(
			FakeText,
			null,
			createElement(FakeText, { style: { fontWeight: '600' } }, 'Alice'),
			' is typing...',
		)
		const btiTree = createElement(TypingText, {
			text: innerText,
			typingUserIds: ['u1'],
		})

		const painted = paintTypingTree(
			btiTree,
			['#ff0000'],
			new Map(),
			c => c,
			FakeText,
		) as ReactElement<ElementProps>

		expect(isValidElement(painted)).toBe(true)
		const textEl = painted.props.text as ReactElement<ElementProps>
		const spans = textEl.props.children as Array<
			ReactElement<ElementProps> | string
		>
		expect((spans[0] as ReactElement<ElementProps>).props.style).toEqual([
			{ fontWeight: '600' },
			{ color: '#ff0000' },
		])
	})

	it('leaves "Several people are typing..." unchanged', () => {
		const el = createElement(FakeText, null, 'Several people are typing...')
		const result = paintTypingTextElement(el, ['#ff0000'], new Map())
		expect(result).toBe(el)
	})
})

describe('RoleColourEverywhere composer mentions', () => {
	it('annotates and colours @username and @tag#discrim mentions in the message box', () => {
		const text = 'hey @alice and @bob#1234 and @plain'
		const users = [
			{ id: 'u1', text: 'alice#0' },
			{ id: 'u2', text: 'bob#1234' },
			{ id: 'u3', text: 'plain#0' },
		]
		const rawNodes = [
			{ location: 4, length: 6 },
			{ location: 15, length: 9 },
			{ location: 29, length: 6 },
		]

		const annotated = annotateComposerUserMentions(
			rawNodes,
			text,
			'g1',
			users,
			members,
		)
		expect(annotated[0].data).toEqual({ colour: '#ff0000' })
		expect(annotated[1].data).toEqual({ colour: '#00ff00' })
		expect(annotated[2].data).toBeUndefined()

		const parsed = [
			{
				...annotated[0],
				type: UserHighlightNodeType,
				style: { color: 0x5865f2, fontWeight: 'bold', backgroundStyle: null },
			},
			{
				...annotated[1],
				type: UserHighlightNodeType,
				style: { color: 0x5865f2, fontWeight: 'bold', backgroundStyle: null },
			},
			{
				...annotated[2],
				type: UserHighlightNodeType,
				style: { color: 0x5865f2, fontWeight: 'bold', backgroundStyle: null },
			},
			{
				location: 0,
				length: 3,
				type: 4, // ROLE_HIGHLIGHT should remain untouched
				style: { color: 0x123456, fontWeight: 'bold' },
				data: { color: '#123456' },
			},
		]

		const styled = applyComposerMentionColours(parsed)
		expect(styled[0].style).toEqual({
			color: hexToArgb('#ff0000'),
			fontWeight: 'bold',
			backgroundStyle: null,
		})
		expect(styled[1].style).toEqual({
			color: hexToArgb('#00ff00'),
			fontWeight: 'bold',
			backgroundStyle: null,
		})
		// Member with no role colour keeps Discord's default mention colour.
		expect(styled[2]).toBe(parsed[2])
		// Non-USER_HIGHLIGHT nodes are untouched.
		expect(styled[3]).toBe(parsed[3])
	})

	it('caches resolved mention usernames so repeated parses skip scanning guild users, and invalidates stale entries', () => {
		const cache = new Map<string, string>()
		let getUsersCalls = 0
		const users = [
			{ id: 'u1', text: 'alice#0' },
			{ id: 'u2', text: 'bob#1234' },
		]
		const lazyUsers = () => {
			getUsersCalls++
			return users
		}

		let validId = 'u1'
		const first = annotateComposerUserMentions(
			[{ location: 0, length: 6 }],
			'@alice hello',
			'g1',
			lazyUsers,
			members,
			cache,
			id => id === validId,
		)
		expect(first[0].data).toEqual({ colour: '#ff0000' })
		expect(getUsersCalls).toBe(1)
		expect(cache.get('alice')).toBe('u1')

		// Subsequent keystrokes resolve from cache without touching the guild user list.
		const second = annotateComposerUserMentions(
			[{ location: 0, length: 6 }],
			'@alice hello world',
			'g1',
			lazyUsers,
			members,
			cache,
			id => id === validId,
		)
		expect(second[0].data).toEqual({ colour: '#ff0000' })
		expect(getUsersCalls).toBe(1)

		// When a cached entry becomes invalid (e.g. rename), it re-resolves from the user source.
		validId = 'u2'
		const refreshed = annotateComposerUserMentions(
			[{ location: 0, length: 6 }],
			'@alice hello',
			'g1',
			() => {
				getUsersCalls++
				return [{ id: 'u2', text: 'alice#0' }]
			},
			members,
			cache,
			id => id === validId,
		)
		expect(refreshed[0].data).toEqual({ colour: '#00ff00' })
		expect(getUsersCalls).toBe(2)
		expect(cache.get('alice')).toBe('u2')
	})

	it('prefers exact tag match over legacy base-name match and handles both in one message', () => {
		const text = '@bob#1234 and @bob'
		const users = [
			{ id: 'u2', text: 'bob#1234' },
			{ id: 'u1', text: 'bob' },
		]
		const annotated = annotateComposerUserMentions(
			[
				{ location: 0, length: 9 },
				{ location: 14, length: 4 },
			],
			text,
			'g1',
			users,
			members,
		)
		expect(annotated[0].data).toEqual({ colour: '#00ff00' })
		expect(annotated[1].data).toEqual({ colour: '#ff0000' })
	})
})
