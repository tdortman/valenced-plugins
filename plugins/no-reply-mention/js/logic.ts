export interface NoReplyMentionSettings {
	/**
	 * true: disable pings by default and only ping listed users/roles.
	 * false: ping by default and suppress pings for listed users/roles.
	 */
	shouldPingListed: boolean
	userList: string
	roleList: string
}

export const DefaultSettings: NoReplyMentionSettings = {
	shouldPingListed: true,
	userList: '',
	roleList: '',
}

export function parseIdList(input: string): Set<string> {
	const ids = new Set<string>()
	for (const part of input.split(/[\s,]+/)) {
		if (part) ids.add(part)
	}
	return ids
}

export interface ReplyTarget {
	authorId?: string
	authorRoles?: readonly string[]
}

export function computeShouldMention(
	target: ReplyTarget,
	settings: NoReplyMentionSettings,
	currentShouldMention?: boolean,
): boolean {
	// Never turn on mentions Discord already disabled (e.g. self-replies or DMs).
	if (currentShouldMention === false) return false

	const users = parseIdList(settings.userList)
	const roles = parseIdList(settings.roleList)

	let listed = target.authorId != null && users.has(target.authorId)
	if (!listed && roles.size > 0 && target.authorRoles) {
		listed = target.authorRoles.some(role => roles.has(role))
	}

	return settings.shouldPingListed ? listed : !listed
}
