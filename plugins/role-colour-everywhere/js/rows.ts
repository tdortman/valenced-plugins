import {
	blendArgb,
	extractColourHexes,
	hexToArgb,
	hexToRgbInt,
} from './colours'
import type { MemberLike } from './types'

export interface MentionNode {
	type?: string
	userId?: string
	roleId?: string
	guildId?: string | null
	content?: unknown
	items?: unknown
	color?: number
	roleColor?: number
	roleColors?: {
		primaryColor: number
		secondaryColor?: number
		tertiaryColor?: number
	}
	colorString?: string
}

export interface ChatEmbed {
	description?: unknown
}

export interface ChatMessage {
	authorId?: string
	channelId?: string
	guildId?: string | null
	state?: string
	textColor?: number
	content?: unknown
	embeds?: ChatEmbed[]
	referencedMessage?: { message?: ChatMessage }
}

export interface ChatRow {
	type?: number
	message?: ChatMessage
}

export interface ChatColourOptions {
	chatMentions: boolean
	colourChatMessages: boolean
	messageSaturation: number
}

export interface MemberLookup {
	getMember(guildId: string, userId: string): MemberLike | undefined
}

interface TintState {
	base: number
	applied: number
	role: number
	saturation: number
}

const MessageRowType = 1
const MaxWalkNodes = 400

// Remember the untinted textColor for reused message objects so tinting never compounds
// and turning the setting off restores the original colour cleanly.
const messageTints = new WeakMap<ChatMessage, TintState>()

function mentionColourPatch(
	node: MentionNode,
	members: MemberLookup,
	defaultGuildId?: string | null,
): MentionNode | undefined {
	if (node.type !== 'mention' || !node.userId || node.roleId) return undefined
	if (typeof node.roleColor === 'number' && node.roleColor > 0) return undefined

	const guildId = node.guildId ?? defaultGuildId
	if (!guildId) return undefined

	const member = members.getMember(guildId, node.userId)
	const hexes = extractColourHexes(member?.colorStrings, member?.colorString)
	const rgb = hexes
		.map(hexToRgbInt)
		.filter((v): v is number => v !== null && v > 0)

	const [primary, secondary, tertiary] = rgb
	if (primary === undefined) return undefined

	return {
		roleColor: primary,
		color: primary,
		colorString: hexes[0],
		roleColors: {
			primaryColor: primary,
			...(secondary !== undefined ? { secondaryColor: secondary } : {}),
			...(tertiary !== undefined ? { tertiaryColor: tertiary } : {}),
		},
	}
}

function colourNode(
	value: unknown,
	members: MemberLookup,
	defaultGuildId: string | null | undefined,
	visited: Set<object>,
): unknown {
	if (!value || typeof value !== 'object') return value
	if (visited.has(value) || visited.size >= MaxWalkNodes) return value
	visited.add(value)

	const node = value as MentionNode
	const content = colourNodes(node.content, members, defaultGuildId, visited)
	const items = colourNodes(node.items, members, defaultGuildId, visited)
	const patch = mentionColourPatch(node, members, defaultGuildId)

	if (!patch && content === node.content && items === node.items) return node

	const copy: MentionNode = { ...node, ...patch }
	if (content !== node.content) copy.content = content
	if (items !== node.items) copy.items = items
	return copy
}

// Discord caches parsed content ASTs across renders, so only copy nodes on write.
function colourNodes(
	nodes: unknown,
	members: MemberLookup,
	defaultGuildId: string | null | undefined,
	visited: Set<object>,
): unknown {
	if (!Array.isArray(nodes)) return nodes

	let copy: unknown[] | undefined
	for (let i = 0; i < nodes.length; i++) {
		const updated = colourNode(nodes[i], members, defaultGuildId, visited)
		if (updated === nodes[i]) continue
		copy ??= [...nodes]
		copy[i] = updated
	}
	return copy ?? nodes
}

function tintMessageText(
	message: ChatMessage,
	members: MemberLookup,
	guildId: string | null | undefined,
	options: ChatColourOptions,
): void {
	if (typeof message.textColor !== 'number') return

	const previous = messageTints.get(message)
	const unchanged = previous?.applied === message.textColor
	const base = unchanged ? previous.base : message.textColor

	const shouldTint =
		options.colourChatMessages &&
		options.messageSaturation > 0 &&
		message.state !== 'SEND_FAILED' &&
		!!guildId &&
		!!message.authorId

	if (!shouldTint) {
		if (unchanged) {
			message.textColor = base
			messageTints.delete(message)
		}
		return
	}

	const member = members.getMember(guildId, message.authorId!)
	const hex = extractColourHexes(member?.colorStrings, member?.colorString)[0]
	const roleArgb = hex ? hexToArgb(hex) : null
	if (roleArgb === null) {
		if (unchanged) {
			message.textColor = base
			messageTints.delete(message)
		}
		return
	}

	const saturation = Math.round(options.messageSaturation)
	if (
		unchanged &&
		previous.role === roleArgb &&
		previous.saturation === saturation
	) {
		return
	}

	const applied = blendArgb(base, roleArgb, saturation)
	message.textColor = applied
	messageTints.set(message, { base, applied, role: roleArgb, saturation })
}

export function applyChatRoleColours(
	row: ChatRow | null | undefined,
	members: MemberLookup,
	resolveGuildId: (channelId?: string) => string | undefined,
	options: ChatColourOptions,
): void {
	if (row?.type !== undefined && row.type !== MessageRowType) return
	const message = row?.message
	if (!message) return

	const guildId = message.guildId ?? resolveGuildId(message.channelId)

	if (options.chatMentions) {
		const visited = new Set<object>()
		if (message.content) {
			message.content = colourNodes(message.content, members, guildId, visited)
		}
		if (Array.isArray(message.embeds)) {
			let embedsCopy: ChatEmbed[] | undefined
			for (let i = 0; i < message.embeds.length; i++) {
				const embed = message.embeds[i]
				if (!embed?.description) continue
				const description = colourNodes(
					embed.description,
					members,
					guildId,
					visited,
				)
				if (description === embed.description) continue
				embedsCopy ??= [...message.embeds]
				embedsCopy[i] = { ...embed, description }
			}
			if (embedsCopy) message.embeds = embedsCopy
		}

		const ref = message.referencedMessage
		const refMsg = ref?.message
		if (refMsg?.content) {
			const refGuildId =
				refMsg.guildId ?? resolveGuildId(refMsg.channelId) ?? guildId
			const content = colourNodes(refMsg.content, members, refGuildId, visited)
			if (content !== refMsg.content) {
				message.referencedMessage = { ...ref, message: { ...refMsg, content } }
			}
		}
	}

	tintMessageText(message, members, guildId, options)
}
