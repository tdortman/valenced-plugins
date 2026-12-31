import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { before } from '@valenced/patcher'
import { getErrorStack } from '@valenced/utils/error'
import { computeShouldMention, DefaultSettings } from './logic'
import SettingsComponent from './settings'
import type { DiscordModules } from '@valenced/discord/types'
import type { NoReplyMentionSettings } from './logic'

interface ChannelLike {
	id?: string
	guild_id?: string | null
	getGuildId?: () => string | null | undefined
}

interface MessageLike {
	channel_id?: string
	author?: { id?: string }
}

interface PendingReplyArgs {
	channel?: ChannelLike
	message?: MessageLike
	messageId?: string
	shouldMention?: boolean
}

interface PendingReplyActions {
	createPendingReply(reply: PendingReplyArgs, ...rest: unknown[]): unknown
	createShallowPendingReply(
		reply: PendingReplyArgs,
		...rest: unknown[]
	): unknown
}

type ChannelStore = DiscordModules.Flux.Store<{
	getChannel(channelId: string): ChannelLike | undefined
}>

type MessageStore = DiscordModules.Flux.Store<{
	getMessage(channelId: string, messageId: string): MessageLike | undefined
}>

type GuildMemberStore = DiscordModules.Flux.Store<{
	getMember(guildId: string, userId: string): { roles?: string[] } | undefined
}>

const Methods = ['createPendingReply', 'createShallowPendingReply'] as const

function resolveGuildId(reply: PendingReplyArgs): string | undefined {
	const direct = reply.channel?.guild_id ?? reply.channel?.getGuildId?.()
	if (direct) return direct
	const channelId = reply.channel?.id ?? reply.message?.channel_id
	if (!channelId) return undefined
	const store = Stores.ChannelStore as ChannelStore | undefined
	return store?.getChannel?.(channelId)?.guild_id ?? undefined
}

function resolveAuthorId(reply: PendingReplyArgs): string | undefined {
	if (reply.message?.author?.id != null) return String(reply.message.author.id)
	if (reply.messageId && reply.channel?.id) {
		const store = Stores.MessageStore as MessageStore | undefined
		const id = store?.getMessage?.(reply.channel.id, reply.messageId)?.author
			?.id
		if (id != null) return String(id)
	}
	return undefined
}

function isPendingReply(value: unknown): value is PendingReplyArgs {
	return (
		typeof value === 'object' &&
		value !== null &&
		('shouldMention' in value ||
			'message' in value ||
			('messageId' in value && 'channel' in value))
	)
}

export default plugin<{ jsonStorage: NoReplyMentionSettings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	start({ cleanup, jsonStorage, plugin }) {
		cleanup(
			// modules/replies/PendingReplyActionCreators.tsx
			getModules(
				withProps<PendingReplyActions>('createPendingReply'),
				actions => {
					for (const method of Methods) {
						if (typeof actions[method] !== 'function') continue

						cleanup(
							before(actions, method, args => {
								try {
									const [reply] = args
									if (!isPendingReply(reply)) return args

									const settings: NoReplyMentionSettings = {
										...DefaultSettings,
										...jsonStorage.cache,
									}
									const authorId = resolveAuthorId(reply)
									const guildId = resolveGuildId(reply)
									const memberStore = Stores.GuildMemberStore as
										| GuildMemberStore
										| undefined
									const authorRoles =
										authorId && guildId
											? memberStore?.getMember?.(guildId, authorId)?.roles
											: undefined

									reply.shouldMention = computeShouldMention(
										{ authorId, authorRoles },
										settings,
										reply.shouldMention,
									)
								} catch (e) {
									plugin.reportError(
										`Failed to adjust reply mention in ${method}: ${getErrorStack(e)}`,
									)
								}

								return args
							}),
						)
					}
				},
				{ max: 1 },
			),
		)
	},
	SettingsComponent,
})
