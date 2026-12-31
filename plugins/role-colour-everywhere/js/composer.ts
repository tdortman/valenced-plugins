import { hexToArgb, primaryColourHex } from './colours'
import type { MemberLike } from './types'

export interface HighlightUser {
	id: string
	text: string
}

export interface ChatInputHighlightNode {
	location: number
	length: number
	type?: number
	style?: Record<string, unknown> | null
	data?: Record<string, unknown> | null
	[key: string]: unknown
}

export interface MemberLookup {
	getMember(guildId: string, userId: string): MemberLike | undefined
}

export const UserHighlightNodeType = 3

/**
 * Annotates `getUsernameHighlightNodes` results with each mentioned user's top role hex colour.
 */
export function annotateComposerUserMentions(
	nodes: readonly ChatInputHighlightNode[],
	text: string,
	guildId: string,
	users: readonly HighlightUser[],
	members: MemberLookup,
): ChatInputHighlightNode[] {
	if (!nodes.length || !users.length) return [...nodes]

	const byTag = new Map<string, string>()
	const byName = new Map<string, string>()
	for (const user of users) {
		if (!user?.id || !user.text) continue
		byTag.set(user.text, user.id)
		const base = user.text.split('#')[0]
		if (base && !byName.has(base)) byName.set(base, user.id)
	}

	let copy: ChatInputHighlightNode[] | undefined
	for (let i = 0; i < nodes.length; i++) {
		const node = nodes[i]
		if (typeof node?.location !== 'number' || typeof node.length !== 'number') {
			continue
		}

		const raw = text
			.slice(node.location, node.location + node.length)
			.replace(/^@/, '')
			.trim()
		if (!raw) continue

		const userId = byTag.get(raw) ?? byName.get(raw)
		if (!userId) continue

		const colour = primaryColourHex(members.getMember(guildId, userId))
		if (!colour) continue

		copy ??= [...nodes]
		copy[i] = {
			...node,
			data: { ...node.data, colour },
		}
	}

	return copy ?? [...nodes]
}

/**
 * Applies attached role colours to parsed `USER_HIGHLIGHT` composer nodes.
 */
export function applyComposerMentionColours(
	nodes: readonly ChatInputHighlightNode[],
	userHighlightType = UserHighlightNodeType,
	resolveColour: (hex: string) => number | null = hexToArgb,
): ChatInputHighlightNode[] {
	if (!nodes.length) return [...nodes]

	let copy: ChatInputHighlightNode[] | undefined
	for (let i = 0; i < nodes.length; i++) {
		const node = nodes[i]
		if (node?.type !== userHighlightType) continue
		const hex = node.data?.colour
		if (typeof hex !== 'string') continue

		const colour = resolveColour(hex)
		if (colour === null) continue

		copy ??= [...nodes]
		copy[i] = {
			...node,
			style: {
				...node.style,
				color: colour,
			},
		}
	}

	return copy ?? [...nodes]
}
