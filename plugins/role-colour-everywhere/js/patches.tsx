import { Design } from '@valenced/discord/design'
import { Stores } from '@valenced/discord/flux'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { getModules } from '@valenced/modules/finders'
import { withName, withProps } from '@valenced/modules/finders/filters'
import { after, instead } from '@valenced/patcher'
import { getErrorStack } from '@valenced/utils/error'
import { cloneElement, createElement, isValidElement } from 'react'
import { processColor } from 'react-native'
import { hexToArgb, primaryColourHex } from './colours'
import {
	annotateComposerUserMentions,
	applyComposerMentionColours,
	UserHighlightNodeType,
} from './composer'
import { applyChatRoleColours } from './rows'
import { paintTypingTree } from './typing'
import type { DiscordModules } from '@valenced/discord/types'
import type { FC, MemoExoticComponent, ReactElement, ReactNode } from 'react'
import type { ChatInputHighlightNode, HighlightUser } from './composer'
import type { ChatRow } from './rows'
import type {
	MemberLike,
	RoleColourSettings,
	RoleLike,
	UserLike,
} from './types'
import type { ElementProps, SyncComponent } from './typing'

type ChannelStore = DiscordModules.Flux.Store<{
	getChannel(channelId?: string): { guild_id?: string | null } | undefined
}>

type GuildMemberStore = DiscordModules.Flux.Store<{
	getMember(guildId: string, userId: string): MemberLike | undefined
	getMembers?(guildId: string): MemberLike[] | undefined
}>

type GuildRoleStore = DiscordModules.Flux.Store<{
	getRole(guildId: string, roleId: string): RoleLike | undefined
}>

type UserStore = DiscordModules.Flux.Store<{
	getUser(userId: string): UserLike | undefined
}>

type RelationshipStore = DiscordModules.Flux.Store<{
	getNickname?(userId: string): string | null | undefined
}>

interface RowManager {
	prototype: {
		generate(input: unknown): ChatRow
	}
}

interface BasicChannel {
	id: string
	guild_id?: string | null
	getGuildId?: () => string | null | undefined
}

interface OptionValueParserModule {
	getUsers?(channel: BasicChannel): HighlightUser[]
}

interface ChatInputCommandOptionParserModule {
	getUsernameHighlightNodes(
		channel: BasicChannel,
		text: string,
	): ChatInputHighlightNode[]
}

interface ChatInputParserModule {
	default?: {
		prototype?: {
			parse(text: string, ...rest: unknown[]): ChatInputHighlightNode[]
		}
	}
	ChatInputNodeType?: {
		USER_HIGHLIGHT?: number
	}
}

interface TypingIndicatorInnerProps {
	channel?: BasicChannel
	typingUserIds?: string[]
	[key: string]: unknown
}

type RenderTypingItem = (
	...args: unknown[]
) => ReactElement<TypingIndicatorInnerProps>

type MemoComponent<P> = MemoExoticComponent<FC<P>> & { type: FC<P> }

interface UsersFastListProps {
	getItemProps?: (
		section: number,
		index: number,
	) => { props?: { guildId?: string; user?: { id?: string } } } | undefined
	getSectionProps?: (
		section: number,
	) => { props?: { title?: string } } | undefined
}

interface VoiceUserNameItemProps {
	guildId?: string
	user?: { id?: string }
	member?: MemberLike | null
}

interface ReactionsProps {
	channelId?: string
}

interface PollVotesProps {
	channelId?: string
}

interface ComponentWrapper {
	type?: unknown
	render?: unknown
}

interface ListElementProps extends ElementProps {
	renderSectionHeader?: (section: number, ...rest: unknown[]) => ReactNode
	renderItem?: (...args: unknown[]) => ReactNode
	colorOverride?: unknown
	label?: unknown
	user?: { id?: string }
	nick?: string | null
	nicknameStyle?: unknown
	usernameStyle?: unknown
}

function getGuildId(channelId?: string): string | undefined {
	if (!channelId) return undefined
	const store = Stores.ChannelStore as ChannelStore | undefined
	return store?.getChannel?.(channelId)?.guild_id ?? undefined
}

function getMember(guildId: string, userId: string): MemberLike | undefined {
	const store = Stores.GuildMemberStore as GuildMemberStore | undefined
	return store?.getMember?.(guildId, userId)
}

function getMemberColour(guildId?: string, userId?: string): string | null {
	if (!guildId || !userId) return null
	return primaryColourHex(getMember(guildId, userId))
}

function getComposerUsers(
	channel: BasicChannel,
	guildId: string,
	missing: ReadonlySet<string>,
	optionValueParser?: OptionValueParserModule,
	capturedUsers?: readonly HighlightUser[],
): readonly HighlightUser[] {
	if (capturedUsers?.length) return capturedUsers

	const fromParser = optionValueParser?.getUsers?.(channel)
	if (fromParser?.length) return fromParser

	const memberStore = Stores.GuildMemberStore as GuildMemberStore | undefined
	const userStore = Stores.UserStore as UserStore | undefined
	const out: HighlightUser[] = []
	for (const member of memberStore?.getMembers?.(guildId) ?? []) {
		if (!member?.userId) continue
		const user = userStore?.getUser?.(member.userId)
		const tag = user?.tag ?? user?.username
		if (!tag) continue
		const hash = tag.indexOf('#')
		const base = hash > 0 ? tag.slice(0, hash) : tag
		if (missing.has(tag) || missing.has(base)) {
			out.push({ id: member.userId, text: tag })
		}
	}
	return out
}

function isCachedComposerUserValid(
	guildId: string,
	userId: string,
	raw: string,
): boolean {
	const member = getMember(guildId, userId)
	if (!member) return false
	const userStore = Stores.UserStore as UserStore | undefined
	const user = userStore?.getUser?.(userId)
	if (!user) return true
	return (
		user.tag === raw ||
		user.username === raw ||
		user.globalName === raw ||
		member.nick === raw
	)
}

function patchComponentExport<P>(
	mod: Record<string, unknown>,
	key: string,
	transform: (props: P, result: ReactNode) => ReactNode,
	report: (context: string, error: unknown) => void,
): () => void {
	const component = mod?.[key]
	if (!component) return () => {}

	const wrapper = component as ComponentWrapper
	const inner = wrapper.type as ComponentWrapper | undefined

	let target:
		| [Record<string, (...args: unknown[]) => unknown>, string]
		| undefined
	if (typeof component === 'function') {
		target = [mod as Record<string, (...args: unknown[]) => unknown>, key]
	} else if (typeof wrapper.type === 'function') {
		target = [
			wrapper as Record<string, (...args: unknown[]) => unknown>,
			'type',
		]
	} else if (typeof wrapper.render === 'function') {
		target = [
			wrapper as Record<string, (...args: unknown[]) => unknown>,
			'render',
		]
	} else if (inner && typeof inner.render === 'function') {
		target = [
			inner as Record<string, (...args: unknown[]) => unknown>,
			'render',
		]
	}

	if (!target) return () => {}

	return instead(target[0], target[1], function (args: unknown[], orig) {
		const result = Reflect.apply(orig, this, args) as ReactNode
		try {
			return transform(args[0] as P, result)
		} catch (e) {
			report(key, e)
			return result
		}
	})
}

function appendTextColour(element: ReactElement<ElementProps>, colour: string) {
	return cloneElement(element, {
		style: [element.props?.style, { color: colour }],
	})
}

function buildTypingNameColours(
	guildId: string,
	typingUserIds: readonly string[],
): Map<string, string> {
	const UserStore = Stores.UserStore as UserStore | undefined
	const RelationshipStore = Stores.RelationshipStore as
		| RelationshipStore
		| undefined
	const counts = new Map<string, number>()
	const colours = new Map<string, string>()

	for (const userId of typingUserIds) {
		const member = getMember(guildId, userId)
		const colour = primaryColourHex(member)
		if (!colour) continue
		const user = UserStore?.getUser?.(userId)
		const candidates = new Set<string>()
		for (const name of [
			member?.nick,
			RelationshipStore?.getNickname?.(userId),
			user?.globalName,
			user?.username,
		]) {
			if (name) candidates.add(name)
		}
		for (const name of candidates) {
			counts.set(name, (counts.get(name) ?? 0) + 1)
			colours.set(name, colour)
		}
	}

	// Drop ambiguous names shared by multiple typing users.
	for (const [name, count] of counts) {
		if (count > 1) colours.delete(name)
	}
	return colours
}

export function installPatches(
	getSettings: () => RoleColourSettings,
	reportError: (message: string) => void,
	cleanup: (...callbacks: Array<() => void>) => void,
): void {
	let active = true
	cleanup(() => {
		active = false
	})

	const report = (context: string, error: unknown) => {
		reportError(`[RoleColourEverywhere] ${context}: ${getErrorStack(error)}`)
	}

	const memberLookup = {
		getMember: (guildId: string, userId: string) => getMember(guildId, userId),
	}

	// 1. Chat mentions + optional message text tinting.
	// modules/messages/native/renderer/RowGenerator.tsx
	cleanup(
		getModules(withName<RowManager>('RowManager'), ({ prototype }) => {
			if (typeof prototype?.generate !== 'function') return
			cleanup(
				after(prototype, 'generate', row => {
					try {
						const settings = getSettings()
						applyChatRoleColours(row, memberLookup, getGuildId, {
							chatMentions: active && settings.chatMentions,
							colourChatMessages: active && settings.colourChatMessages,
							messageSaturation: settings.messageSaturation,
						})
					} catch (e) {
						report('RowManager.generate', e)
					}
					return row
				}),
			)
		}),
	)

	// 1b. Message box (chat input) @user mention highlighting.
	let optionValueParser: OptionValueParserModule | undefined
	let capturingUsers = false
	let capturedUsers: readonly HighlightUser[] | undefined
	const guildNameCache = new Map<string, Map<string, string>>()
	const nativeColourCache = new Map<string, number | null>()

	const getGuildNameCache = (guildId: string): Map<string, string> => {
		let cache = guildNameCache.get(guildId)
		if (!cache) {
			if (guildNameCache.size >= 16) {
				const oldest = guildNameCache.keys().next().value
				if (oldest !== undefined) guildNameCache.delete(oldest)
			}
			cache = new Map<string, string>()
			guildNameCache.set(guildId, cache)
		}
		return cache
	}

	cleanup(() => {
		guildNameCache.clear()
		nativeColourCache.clear()
		capturedUsers = undefined
	})

	cleanup(
		getModuleWithImportedPath<OptionValueParserModule>(
			'modules/chat_input/native/ApplicationCommandOptionValueParser.tsx',
			mod => {
				optionValueParser = mod
				if (typeof mod?.getUsers === 'function') {
					cleanup(
						after(mod as Required<OptionValueParserModule>, 'getUsers', res => {
							if (capturingUsers && Array.isArray(res)) {
								capturedUsers = res
							}
							return res
						}),
					)
				}
			},
		),
		// modules/chat_input/native/ChatInputCommandOptionParser.tsx
		getModules(
			withProps<ChatInputCommandOptionParserModule>(
				'getUsernameHighlightNodes',
			),
			mod => {
				if (typeof mod?.getUsernameHighlightNodes !== 'function') return
				cleanup(
					instead(
						mod,
						'getUsernameHighlightNodes',
						function (args: [BasicChannel, string], orig) {
							const prevCapturing = capturingUsers
							capturingUsers = true
							capturedUsers = undefined
							let result: ChatInputHighlightNode[]
							let captured: readonly HighlightUser[] | undefined
							try {
								result = Reflect.apply(
									orig,
									this,
									args,
								) as ChatInputHighlightNode[]
								captured = capturedUsers
							} finally {
								capturingUsers = prevCapturing
								capturedUsers = undefined
							}
							try {
								const [channel, text] = args
								if (
									!active ||
									!getSettings().chatMentions ||
									!Array.isArray(result) ||
									!result.length ||
									typeof text !== 'string'
								) {
									return result
								}

								const guildId =
									channel?.guild_id ?? channel?.getGuildId?.() ?? undefined
								if (!guildId) return result

								const nameCache = getGuildNameCache(guildId)
								return annotateComposerUserMentions(
									result,
									text,
									guildId,
									missing =>
										getComposerUsers(
											channel,
											guildId,
											missing,
											optionValueParser,
											captured,
										),
									memberLookup,
									nameCache,
									(userId, raw) =>
										isCachedComposerUserValid(guildId, userId, raw),
								)
							} catch (e) {
								report('getUsernameHighlightNodes', e)
								return result
							}
						},
					),
				)
			},
			{ max: 1 },
		),
		// modules/chat_input/native/ChatInputParser.tsx
		getModules(
			withProps<ChatInputParserModule>('ChatInputNodeType'),
			mod => {
				const proto = mod?.default?.prototype
				if (typeof proto?.parse !== 'function') return
				const userHighlightType =
					mod.ChatInputNodeType?.USER_HIGHLIGHT ?? UserHighlightNodeType
				const resolveNativeColour = (hex: string): number | null => {
					if (nativeColourCache.has(hex)) {
						return nativeColourCache.get(hex) ?? null
					}
					const processed = processColor(hex)
					const resolved =
						typeof processed === 'number' ? processed : hexToArgb(hex)
					if (nativeColourCache.size >= 256) nativeColourCache.clear()
					nativeColourCache.set(hex, resolved)
					return resolved
				}

				cleanup(
					after(proto, 'parse', nodes => {
						try {
							if (
								!active ||
								!getSettings().chatMentions ||
								!Array.isArray(nodes) ||
								!nodes.length
							) {
								return nodes
							}
							return applyComposerMentionColours(
								nodes,
								userHighlightType,
								resolveNativeColour,
							)
						} catch (e) {
							report('ChatInputParser.parse', e)
							return nodes
						}
					}),
				)
			},
			{ max: 1 },
		),
	)

	// 2. Channel typing indicator (compatible with stock Discord and better-typing-indicators).
	// modules/chat/native/TypingIndicator.tsx
	const wrappedTypingRenderItems = new WeakMap<
		RenderTypingItem,
		RenderTypingItem
	>()
	const wrappedTypingComponents = new WeakMap<
		SyncComponent<TypingIndicatorInnerProps>,
		SyncComponent<TypingIndicatorInnerProps>
	>()
	const customTypingColours = new WeakMap<
		SyncComponent<ElementProps>,
		{
			wrapped: SyncComponent<ElementProps>
			userColours: ReadonlyArray<string | null>
			nameColours: ReadonlyMap<string, string>
		}
	>()

	const wrapCustomTyping = (
		component: SyncComponent<ElementProps>,
		userColours: ReadonlyArray<string | null>,
		nameColours: ReadonlyMap<string, string>,
	): SyncComponent<ElementProps> => {
		let entry = customTypingColours.get(component)
		if (!entry) {
			const state = {
				wrapped: null as unknown as SyncComponent<ElementProps>,
				userColours,
				nameColours,
			}
			state.wrapped = props => {
				const tree = component(props)
				if (!active || !getSettings().typingUsers) return tree
				return paintTypingTree(
					tree,
					state.userColours,
					state.nameColours,
					wrapCustomTyping,
					Design.Text,
				)
			}
			entry = state
			customTypingColours.set(component, entry)
		} else {
			entry.userColours = userColours
			entry.nameColours = nameColours
		}
		return entry.wrapped
	}

	const getWrappedTypingInner = (
		Inner: SyncComponent<TypingIndicatorInnerProps>,
	): SyncComponent<TypingIndicatorInnerProps> => {
		let Wrapped = wrappedTypingComponents.get(Inner)
		if (!Wrapped) {
			Wrapped = props => {
				const tree = Inner(props)
				try {
					const settings = getSettings()
					const guildId = props.channel?.guild_id
					const ids = props.typingUserIds
					if (!active || !settings.typingUsers || !guildId || !ids?.length) {
						return tree
					}
					const userColours = ids.map(id => getMemberColour(guildId, id))
					if (!userColours.some(Boolean)) return tree
					const nameColours = buildTypingNameColours(guildId, ids)
					return paintTypingTree(
						tree,
						userColours,
						nameColours,
						wrapCustomTyping,
						Design.Text,
					)
				} catch (e) {
					report('TypingIndicatorInner', e)
					return tree
				}
			}
			wrappedTypingComponents.set(Inner, Wrapped)
		}
		return Wrapped
	}

	cleanup(
		getModules(
			withProps<{
				default: MemoComponent<{ channel: BasicChannel }>
				useTypingUserIdsForDisplay: unknown
			}>('useTypingUserIdsForDisplay'),
			TypingIndicatorModule => {
				const TypingIndicator = TypingIndicatorModule.default
				if (typeof TypingIndicator?.type !== 'function') return

				cleanup(
					after(TypingIndicator, 'type', tree => {
						if (!isValidElement<{ renderItem?: RenderTypingItem }>(tree)) {
							return tree
						}
						const renderItem = tree.props.renderItem
						if (typeof renderItem !== 'function') return tree

						let wrapped = wrappedTypingRenderItems.get(renderItem)
						if (!wrapped) {
							wrapped = (...args) => {
								const element = renderItem(...args)
								if (
									!isValidElement<TypingIndicatorInnerProps>(element) ||
									typeof element.type !== 'function'
								) {
									return element
								}
								const WrappedInner = getWrappedTypingInner(
									element.type as SyncComponent<TypingIndicatorInnerProps>,
								)
								return createElement(WrappedInner, {
									...element.props,
									key: element.key,
								})
							}
							wrappedTypingRenderItems.set(renderItem, wrapped)
						}

						return cloneElement(tree, { renderItem: wrapped })
					}),
				)
			},
		),
	)

	// 3. Member list role section headers.
	cleanup(
		getModuleWithImportedPath<Record<string, unknown>>(
			'modules/main_tabs_v2/native/shared_components/user_list/UsersFastList.tsx',
			mod => {
				cleanup(
					patchComponentExport<UsersFastListProps>(
						mod,
						'UsersFastList',
						(props, result) => {
							if (!isValidElement<ListElementProps>(result)) return result
							const renderHeader = result.props?.renderSectionHeader
							if (
								typeof renderHeader !== 'function' ||
								!props?.getSectionProps ||
								!props?.getItemProps
							) {
								return result
							}

							return cloneElement(result, {
								renderSectionHeader: (section: number, ...rest: unknown[]) => {
									const header = renderHeader(section, ...rest)
									if (
										!active ||
										!getSettings().memberList ||
										!isValidElement<ListElementProps>(header) ||
										header.props?.colorOverride != null
									) {
										return header
									}

									const title = props.getSectionProps?.(section)?.props?.title
									const first = props.getItemProps?.(section, 0)?.props
									const guildId = first?.guildId
									const userId = first?.user?.id
									if (typeof title !== 'string' || !guildId || !userId) {
										return header
									}

									const roleId = getMember(guildId, userId)?.hoistRoleId
									const roleStore = Stores.GuildRoleStore as
										| GuildRoleStore
										| undefined
									const role = roleId
										? roleStore?.getRole?.(guildId, roleId)
										: undefined
									if (!role?.name || !title.includes(role.name)) return header

									const colour = primaryColourHex(role)
									return colour
										? cloneElement(header, { colorOverride: colour })
										: header
								},
							})
						},
						report,
					),
				)
			},
		),
	)

	// 4. Voice channel connected users.
	cleanup(
		getModuleWithImportedPath<Record<string, unknown>>(
			'modules/guild_sidebar/native/VoiceUserNameItem.tsx',
			mod => {
				cleanup(
					patchComponentExport<VoiceUserNameItemProps>(
						mod,
						'default',
						(props, result) => {
							if (
								!active ||
								!getSettings().voiceUsers ||
								!isValidElement<ElementProps>(result)
							) {
								return result
							}

							const colour =
								primaryColourHex(props?.member) ??
								getMemberColour(props?.guildId, props?.user?.id)
							if (!colour) return result

							const children = result.props?.children
							if (
								!Array.isArray(children) ||
								!isValidElement<ElementProps>(children[0])
							) {
								return result
							}

							const [nameElement, ...rest] = children
							return cloneElement(result, {
								children: [appendTextColour(nameElement, colour), ...rest],
							})
						},
						report,
					),
				)
			},
		),
	)

	// 5. Message reactions sheet user list.
	cleanup(
		getModuleWithImportedPath<Record<string, unknown>>(
			'modules/reactions/native/MessageReactionsContent.tsx',
			mod => {
				cleanup(
					patchComponentExport<ReactionsProps>(
						mod,
						'MessageReactionsContent',
						(props, result) => {
							if (!isValidElement<ListElementProps>(result)) return result
							const guildId = getGuildId(props?.channelId)
							const list = result.props?.children
							if (
								!guildId ||
								!isValidElement<ListElementProps>(list) ||
								typeof list.props?.renderItem !== 'function'
							) {
								return result
							}

							const origRenderItem = list.props.renderItem
							return cloneElement(result, {
								children: cloneElement(list, {
									renderItem: (section: unknown, index: unknown) => {
										const row = origRenderItem(section, index)
										if (
											!active ||
											!getSettings().reactorsList ||
											!isValidElement<ListElementProps>(row)
										) {
											return row
										}

										const children = row.props?.children
										if (!Array.isArray(children)) return row
										const [item, ...rest] = children
										const label = isValidElement<ListElementProps>(item)
											? item.props?.label
											: null
										const userId = isValidElement<ListElementProps>(label)
											? label.props?.user?.id
											: undefined
										const colour = getMemberColour(guildId, userId)
										if (
											!colour ||
											!isValidElement<ListElementProps>(item) ||
											!isValidElement<ListElementProps>(label)
										) {
											return row
										}

										const styledLabel = cloneElement(label, {
											nicknameStyle: [
												label.props.nicknameStyle,
												{ color: colour },
											],
											usernameStyle: label.props.nick
												? label.props.usernameStyle
												: [label.props.usernameStyle, { color: colour }],
										})

										return cloneElement(row, {
											children: [
												cloneElement(item, { label: styledLabel }),
												...rest,
											],
										})
									},
								}),
							})
						},
						report,
					),
				)
			},
		),
	)

	// 6. Poll results voter list.
	const wrappedVotersLists = new WeakMap<
		SyncComponent<ElementProps>,
		{ wrapped: SyncComponent<ElementProps>; guildId: string }
	>()

	const getWrappedVotersList = (
		VotersList: SyncComponent<ElementProps>,
		guildId: string,
	) => {
		let entry = wrappedVotersLists.get(VotersList)
		if (!entry) {
			const state = {
				wrapped: null as unknown as SyncComponent<ElementProps>,
				guildId,
			}
			state.wrapped = props => {
				const rendered = VotersList(props)
				if (!isValidElement<ListElementProps>(rendered)) return rendered
				const list = rendered.props?.children
				if (
					!isValidElement<ListElementProps>(list) ||
					typeof list.props?.renderItem !== 'function'
				) {
					return rendered
				}

				const origRenderItem = list.props.renderItem
				return cloneElement(rendered, {
					children: cloneElement(list, {
						renderItem: (voter: unknown) => {
							const row = origRenderItem(voter)
							if (
								!active ||
								!getSettings().pollResults ||
								!isValidElement<ListElementProps>(row)
							) {
								return row
							}

							const userId = (voter as { item?: { id?: string } } | undefined)
								?.item?.id
							const colour = getMemberColour(state.guildId, userId)
							const label = row.props?.label
							if (!colour || typeof label !== 'string') return row

							return cloneElement(row, {
								label: createElement(
									Design.Text,
									{ variant: 'body-md/semibold', style: { color: colour } },
									label,
								),
							})
						},
					}),
				})
			}
			entry = state
			wrappedVotersLists.set(VotersList, entry)
		} else {
			entry.guildId = guildId
		}
		return entry.wrapped
	}

	cleanup(
		getModuleWithImportedPath<Record<string, unknown>>(
			'modules/polls/native/PollVotesActionSheet.tsx',
			mod => {
				cleanup(
					patchComponentExport<PollVotesProps>(
						mod,
						'default',
						(props, result) => {
							if (!isValidElement<ListElementProps>(result)) return result
							const guildId = getGuildId(props?.channelId)
							const sheet = result.props?.children
							if (!guildId || !isValidElement<ListElementProps>(sheet)) {
								return result
							}
							const children = sheet.props?.children
							if (!Array.isArray(children)) return result

							let changed = false
							const nextChildren = children.map(child => {
								if (
									!isValidElement<ElementProps>(child) ||
									typeof child.type !== 'function' ||
									child.type.name !== 'VotersList'
								) {
									return child
								}
								changed = true
								const Wrapped = getWrappedVotersList(
									child.type as SyncComponent<ElementProps>,
									guildId,
								)
								return createElement(Wrapped, {
									...child.props,
									key: child.key,
								})
							})

							if (!changed) return result
							return cloneElement(result, {
								children: cloneElement(sheet, { children: nextChildren }),
							})
						},
						report,
					),
				)
			},
		),
	)
}
