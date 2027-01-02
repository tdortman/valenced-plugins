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

export type ComposerUsersSource =
	| readonly HighlightUser[]
	| ((missing: ReadonlySet<string>) => readonly HighlightUser[])

function resolveMissingFromUsers(
	users: readonly HighlightUser[],
	missing: Set<string>,
): Map<string, string> {
	const resolved = new Map<string, string>()
	if (!users.length || !missing.size) return resolved

	const baseMatches = new Map<string, string>()
	let singleFirst = -1
	let firstChars: Set<number> | undefined
	if (missing.size === 1) {
		for (const name of missing) singleFirst = name.charCodeAt(0)
	} else {
		firstChars = new Set<number>()
		for (const name of missing) firstChars.add(name.charCodeAt(0))
	}

	for (let i = 0; i < users.length && missing.size > 0; i++) {
		const user = users[i]
		if (!user?.id || !user.text) continue
		const tag = user.text
		const first = tag.charCodeAt(0)
		if (singleFirst >= 0 ? first !== singleFirst : !firstChars!.has(first)) {
			continue
		}

		if (missing.has(tag)) {
			resolved.set(tag, user.id)
			missing.delete(tag)
			if (missing.size === 0) break
		}

		const hash = tag.indexOf('#')
		if (hash > 0) {
			const base = tag.slice(0, hash)
			if (missing.has(base)) {
				// Pomelo usernames (`name#0`) are unique, so resolve immediately without scanning further.
				if (hash + 2 === tag.length && tag.charCodeAt(hash + 1) === 48) {
					resolved.set(base, user.id)
					missing.delete(base)
				} else if (!baseMatches.has(base)) {
					baseMatches.set(base, user.id)
				}
			}
		}
	}

	for (const name of missing) {
		const fallback = baseMatches.get(name)
		if (fallback) resolved.set(name, fallback)
	}
	return resolved
}

/**
 * Annotates `getUsernameHighlightNodes` results with each mentioned user's top role hex colour.
 */
export function annotateComposerUserMentions(
	nodes: readonly ChatInputHighlightNode[],
	text: string,
	guildId: string,
	users: ComposerUsersSource,
	members: MemberLookup,
	nameCache?: Map<string, string>,
	isCachedUserValid?: (userId: string, raw: string) => boolean,
): ChatInputHighlightNode[] {
	if (!nodes.length) return [...nodes]

	const rawNames: Array<string | undefined> = new Array(nodes.length)
	const resolvedIds = new Map<string, string>()
	const missing = new Set<string>()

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
		rawNames[i] = raw

		if (resolvedIds.has(raw) || missing.has(raw)) continue

		const cachedId = nameCache?.get(raw)
		if (cachedId) {
			if (!isCachedUserValid || isCachedUserValid(cachedId, raw)) {
				resolvedIds.set(raw, cachedId)
				continue
			}
			nameCache?.delete(raw)
		}
		missing.add(raw)
	}

	if (missing.size > 0) {
		const list = typeof users === 'function' ? users(missing) : users
		if (list.length) {
			const found = resolveMissingFromUsers(list, missing)
			for (const [name, userId] of found) {
				resolvedIds.set(name, userId)
				nameCache?.set(name, userId)
			}
		}
	}

	if (!resolvedIds.size) return [...nodes]

	let copy: ChatInputHighlightNode[] | undefined
	for (let i = 0; i < nodes.length; i++) {
		const raw = rawNames[i]
		if (!raw) continue

		const userId = resolvedIds.get(raw)
		if (!userId) continue

		const colour = primaryColourHex(members.getMember(guildId, userId))
		if (!colour) continue

		copy ??= [...nodes]
		copy[i] = {
			...nodes[i],
			data: { ...nodes[i].data, colour },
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
