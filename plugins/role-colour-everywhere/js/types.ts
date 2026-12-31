export interface RoleColourSettings {
	chatMentions: boolean
	typingUsers: boolean
	memberList: boolean
	voiceUsers: boolean
	reactorsList: boolean
	pollResults: boolean
	colourChatMessages: boolean
	/** 0-100: how strongly to tint chat message text toward the author's role colour. */
	messageSaturation: number
}

export const DefaultSettings: RoleColourSettings = {
	chatMentions: true,
	typingUsers: true,
	memberList: true,
	voiceUsers: true,
	reactorsList: true,
	pollResults: true,
	colourChatMessages: false,
	messageSaturation: 30,
}

export interface RoleColourStrings {
	primaryColor?: string | null
	secondaryColor?: string | null
	tertiaryColor?: string | null
}

export interface MemberLike {
	userId?: string
	nick?: string | null
	colorString?: string | null
	colorStrings?: RoleColourStrings | null
	hoistRoleId?: string | null
	colorRoleId?: string | null
}

export interface RoleLike {
	name?: string
	colorString?: string | null
	colorStrings?: RoleColourStrings | null
}

export interface UserLike {
	id: string
	tag?: string
	username?: string
	globalName?: string | null
}
