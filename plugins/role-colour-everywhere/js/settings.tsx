import Page from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { DefaultSettings } from './types'
import type { PluginSettingsComponent } from '@valenced/plugins/types'
import type { ComponentProps } from 'react'
import type { RoleColourSettings } from './types'

type SettingsProps = ComponentProps<
	PluginSettingsComponent<{ jsonStorage: RoleColourSettings }>
>

const styles = StyleSheet.create({
	slider: {
		paddingBlockEnd: 24,
	},
})

export default function SettingsComponent({
	api: { jsonStorage: storage },
}: SettingsProps) {
	const { Slider, Stack, TableRow, TableRowGroup, TableSwitchRow, Text } =
		Design
	const settings = { ...DefaultSettings, ...storage.use() }
	const [draggingSaturation, setDraggingSaturation] = useState<number | null>(
		null,
	)
	const saturation = draggingSaturation ?? settings.messageSaturation

	return (
		<Page>
			<ScrollView>
				<Stack spacing={24}>
					<TableRowGroup title="Where to show role colours">
						<TableSwitchRow
							label="Chat mentions"
							subLabel="Show role colours in chat mentions (including in the message box)."
							value={settings.chatMentions}
							onValueChange={chatMentions => storage.set({ chatMentions })}
						/>
						<TableSwitchRow
							label="Typing indicator"
							subLabel="Show role colours in the typing bar."
							value={settings.typingUsers}
							onValueChange={typingUsers => storage.set({ typingUsers })}
						/>
						<TableSwitchRow
							label="Member list role headers"
							subLabel="Show role colours in member list role headers."
							value={settings.memberList}
							onValueChange={memberList => storage.set({ memberList })}
						/>
						<TableSwitchRow
							label="Voice channel members"
							subLabel="Show role colours in the voice chat user list."
							value={settings.voiceUsers}
							onValueChange={voiceUsers => storage.set({ voiceUsers })}
						/>
						<TableSwitchRow
							label="Reactions list"
							subLabel="Show role colours in the reactors list."
							value={settings.reactorsList}
							onValueChange={reactorsList => storage.set({ reactorsList })}
						/>
						<TableSwitchRow
							label="Poll results"
							subLabel="Show role colours in poll results."
							value={settings.pollResults}
							onValueChange={pollResults => storage.set({ pollResults })}
						/>
					</TableRowGroup>

					<TableRowGroup title="Chat messages">
						<TableSwitchRow
							label="Colour chat messages"
							subLabel="Colour chat messages based on the author's role colour."
							value={settings.colourChatMessages}
							onValueChange={colourChatMessages =>
								storage.set({ colourChatMessages })
							}
						/>
						<TableRow
							label="Message colour intensity"
							trailing={
								<Text variant="body-sm/medium" color="text-muted">
									{saturation}%
								</Text>
							}
							subLabel={
								<View style={styles.slider}>
									<Slider
										minValue={0}
										maxValue={100}
										step={1}
										value={saturation}
										onChange={value => {
											setDraggingSaturation(value)
											storage.set({ messageSaturation: value })
										}}
										onChangeEnd={value => {
											setDraggingSaturation(null)
											storage.set({ messageSaturation: value })
										}}
									/>
								</View>
							}
						/>
					</TableRowGroup>
				</Stack>
			</ScrollView>
		</Page>
	)
}
