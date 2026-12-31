import Page from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
import { ScrollView } from 'react-native'
import { DefaultSettings } from './logic'
import type { PluginSettingsComponent } from '@valenced/plugins/types'
import type { ComponentProps } from 'react'
import type { NoReplyMentionSettings } from './logic'

type SettingsProps = ComponentProps<
	PluginSettingsComponent<{ jsonStorage: NoReplyMentionSettings }>
>

export default function SettingsComponent({
	api: { jsonStorage: storage },
}: SettingsProps) {
	const { Stack, TableRadioGroup, TableRadioRow, TextInput } = Design
	const settings = { ...DefaultSettings, ...storage.use() }

	return (
		<Page>
			<ScrollView keyboardShouldPersistTaps="handled">
				<Stack spacing={24}>
					<TableRadioGroup
						title="Behaviour"
						value={settings.shouldPingListed}
						onChange={shouldPingListed => storage.set({ shouldPingListed })}
					>
						<TableRadioRow
							label="Only ping listed users / roles"
							subLabel="Disable reply pings by default, except for the IDs below."
							value={true}
						/>
						<TableRadioRow
							label="Do not ping listed users / roles"
							subLabel="Keep reply pings on by default, except for the IDs below."
							value={false}
						/>
					</TableRadioGroup>
					<Stack spacing={16}>
						<TextInput
							label="User IDs"
							placeholder="Separate IDs with spaces or commas"
							defaultValue={settings.userList}
							onChange={userList => storage.set({ userList })}
						/>
						<TextInput
							label="Role IDs"
							placeholder="Separate IDs with spaces or commas"
							defaultValue={settings.roleList}
							onChange={roleList => storage.set({ roleList })}
						/>
					</Stack>
				</Stack>
			</ScrollView>
		</Page>
	)
}
