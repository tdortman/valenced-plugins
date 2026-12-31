import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { ToastActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { useState } from 'react'
import { ScrollView } from 'react-native'
import {
	clearCustomTheme,
	loadCustomThemeFromDevice,
	loadCustomThemeFromUrl,
} from './index'
import { DefaultSettings } from './theme'
import type { PluginSettingsComponent } from '@valenced/plugins/types'
import type { ComponentProps } from 'react'
import type {
	CustomThemeSlot,
	ShikiCustomThemesSettings,
	ThemePolarity,
} from './theme'

type SettingsProps = ComponentProps<
	PluginSettingsComponent<{ jsonStorage: ShikiCustomThemesSettings }>
>

function showToast(text: string, variant: 'success' | 'critical') {
	ToastActionCreators.open('SHIKI_CUSTOM_THEMES_TOAST', { text, variant })
}

function ThemeSlotSection({
	polarity,
	title,
	description,
	slot,
}: {
	polarity: ThemePolarity
	title: string
	description: string
	slot?: CustomThemeSlot
}) {
	const { Button, Stack, TableRow, TableRowGroup, TextInput } = Design
	const [urlInput, setUrlInput] = useState(slot?.url ?? '')
	const [loading, setLoading] = useState(false)

	const handleLoadUrl = () => {
		if (loading) return
		setLoading(true)
		loadCustomThemeFromUrl(polarity, urlInput)
			.then(label => {
				showToast(
					`Loaded "${label}". Reload Discord to apply to code blocks.`,
					'success',
				)
			})
			.catch(error => {
				showToast(
					error instanceof Error ? error.message : String(error),
					'critical',
				)
			})
			.finally(() => setLoading(false))
	}

	const handlePickFile = () => {
		if (loading) return
		setLoading(true)
		loadCustomThemeFromDevice(polarity)
			.then(label => {
				if (label) {
					showToast(
						`Loaded "${label}". Reload Discord to apply to code blocks.`,
						'success',
					)
				}
			})
			.catch(error => {
				showToast(
					error instanceof Error ? error.message : String(error),
					'critical',
				)
			})
			.finally(() => setLoading(false))
	}

	const handleClear = () => {
		clearCustomTheme(polarity)
			.then(() => {
				setUrlInput('')
				showToast(
					'Custom theme cleared. Reload Discord to restore previous theme.',
					'success',
				)
			})
			.catch(error => {
				showToast(
					error instanceof Error ? error.message : String(error),
					'critical',
				)
			})
	}

	return (
		<Stack spacing={12}>
			<TableRowGroup title={title} description={description}>
				<TableRow
					label={slot ? slot.label : 'No custom theme loaded'}
					subLabel={
						slot
							? (slot.url ?? slot.sourceName ?? 'Stored locally')
							: 'Paste a VS Code theme JSON URL below or pick a local file.'
					}
					trailing={
						slot ? (
							<Button
								size="sm"
								variant="secondary"
								text="Clear"
								onPress={handleClear}
							/>
						) : undefined
					}
				/>
				<TableRow
					label="Pick local .json file"
					subLabel="Import a VS Code / TextMate JSON theme from device storage."
					trailing={<TableRow.Arrow />}
					onPress={handlePickFile}
				/>
			</TableRowGroup>
			<TextInput
				label="Theme JSON URL"
				placeholder="https://raw.githubusercontent.com/.../theme.json"
				value={urlInput}
				isClearable
				onChange={setUrlInput}
			/>
			<Button
				text={loading ? 'Loading…' : 'Load theme URL'}
				variant="primary"
				disabled={loading || !urlInput.trim()}
				onPress={handleLoadUrl}
			/>
		</Stack>
	)
}

export default function SettingsComponent({
	api: { jsonStorage: storage },
}: SettingsProps) {
	const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design
	const settings = { ...DefaultSettings, ...storage.use() }

	return (
		<Page>
			<ScrollView keyboardShouldPersistTaps="handled">
				<Stack spacing={24}>
					<TableRowGroup>
						<TableRow
							icon={<TableRowAssetIcon name="CircleInformationIcon" />}
							label="How it works"
							subLabel="Loading a custom theme injects it into Shiki Codeblocks and selects it automatically. Reload Discord to apply it to chat code blocks; View Raw updates immediately."
						/>
					</TableRowGroup>

					<TableRowGroup title="View Raw">
						<TableSwitchRow
							label="Highlight & zoom View Raw JSON"
							subLabel="Open View Raw message JSON in the zoomable syntax-highlighted viewer using your active Shiki theme."
							value={settings.highlightViewRaw}
							onValueChange={highlightViewRaw =>
								storage.set({ highlightViewRaw })
							}
						/>
					</TableRowGroup>

					<ThemeSlotSection
						polarity="dark"
						title="Custom Dark Theme"
						description="Used for Discord dark, darker, and midnight themes."
						slot={settings.dark}
					/>

					<ThemeSlotSection
						polarity="light"
						title="Custom Light Theme"
						description="Used for Discord light theme."
						slot={settings.light}
					/>
				</Stack>
			</ScrollView>
		</Page>
	)
}
