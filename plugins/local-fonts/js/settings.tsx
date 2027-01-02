import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { ToastActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { ScrollView } from 'react-native'
import { formatAxesSummary, formatScaleSummary } from './fonts'
import {
	clearFontCut,
	setFontCutFromPicker,
	setMatchDiscordSize,
	setUseSystemSans,
} from './index'
import type { PluginSettingsComponent } from '@valenced/plugins/types'
import type { ComponentProps } from 'react'
import type {
	FontCut,
	FontRoleKey,
	LocalFontsSettings,
	RoleFontSet,
} from './fonts'

type SettingsProps = ComponentProps<
	PluginSettingsComponent<{ jsonStorage: LocalFontsSettings }>
>

const Cuts: ReadonlyArray<
	readonly [cut: FontCut, label: string, hint: string]
> = [
	[
		'regular',
		'Regular',
		'Required — variable fonts auto-generate all weights (and italics if supported)',
	],
	['bold', 'Bold (optional)', 'Used for semibold, bold, and extrabold text'],
	['italic', 'Italic (optional)', 'Used for italic text'],
	['boldItalic', 'Bold Italic (optional)', 'Used for bold italic text'],
]

function showToast(text: string, variant: 'success' | 'critical') {
	ToastActionCreators.open('LOCAL_FONTS_TOAST', { text, variant })
}

function RoleSection({
	fontRole,
	title,
	description,
	fontSet,
	matchDiscordSize,
	useSystem,
	onToggleSystem,
}: {
	fontRole: FontRoleKey
	title: string
	description: string
	fontSet: RoleFontSet
	matchDiscordSize: boolean
	useSystem?: boolean
	onToggleSystem?: (enabled: boolean) => void
}) {
	const { Button, TableRow, TableRowGroup, TableSwitchRow } = Design

	const pick = (cut: FontCut) => {
		setFontCutFromPicker(fontRole, cut)
			.then(changed => {
				if (changed) {
					showToast(
						'Font saved. Select it in Themes → Fonts and reload Discord.',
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
	}

	const clear = (cut: FontCut) => {
		clearFontCut(fontRole, cut)
			.then(() => showToast('Font cleared.', 'success'))
			.catch(error => {
				showToast(
					error instanceof Error ? error.message : String(error),
					'critical',
				)
			})
	}

	return (
		<TableRowGroup title={title} description={description}>
			{onToggleSystem && (
				<TableSwitchRow
					label="Use system font"
					subLabel="Uses your device's system font instead of a .ttf / .otf file."
					value={Boolean(useSystem)}
					onValueChange={onToggleSystem}
				/>
			)}
			{!useSystem &&
				Cuts.map(([cut, label, hint]) => {
					const entry = fontSet[cut]
					const parts = entry ? [entry.name] : []
					const axesSummary = formatAxesSummary(entry?.axes)
					if (axesSummary) parts.push(axesSummary)
					const scaleSummary = matchDiscordSize
						? formatScaleSummary(entry?.normalizedScale)
						: null
					if (scaleSummary) parts.push(scaleSummary)
					const subLabel = entry ? parts.join(' · ') : hint
					return (
						<TableRow
							key={cut}
							label={label}
							subLabel={subLabel}
							trailing={
								entry ? (
									<Button
										size="sm"
										variant="secondary"
										text="Clear"
										onPress={() => clear(cut)}
									/>
								) : (
									<TableRow.Arrow />
								)
							}
							onPress={() => pick(cut)}
						/>
					)
				})}
		</TableRowGroup>
	)
}

export default function SettingsComponent({
	api: { jsonStorage: storage },
}: SettingsProps) {
	const { Stack, TableRow, TableRowGroup, TableSwitchRow } = Design
	const settings = storage.use()
	const matchDiscordSize = settings?.matchDiscordSize ?? true

	const toggleSystemSans = (enabled: boolean) => {
		setUseSystemSans(enabled)
			.then(() =>
				showToast(
					'Font saved. Select it in Themes → Fonts and reload Discord.',
					'success',
				),
			)
			.catch(error => {
				showToast(
					error instanceof Error ? error.message : String(error),
					'critical',
				)
			})
	}

	const toggleMatchDiscordSize = (enabled: boolean) => {
		setMatchDiscordSize(enabled)
			.then(() =>
				showToast('Size matching updated. Reload Discord to apply.', 'success'),
			)
			.catch(error => {
				showToast(
					error instanceof Error ? error.message : String(error),
					'critical',
				)
			})
	}

	return (
		<Page>
			<ScrollView>
				<Stack spacing={24}>
					<TableRowGroup>
						<TableRow
							icon={<TableRowAssetIcon name="CircleInformationIcon" />}
							label="How to apply"
							subLabel="Configure your normal and monospace fonts below, then select the Local Fonts pack under Settings → Valenced → Themes → Fonts and reload Discord."
						/>
						<TableSwitchRow
							label="Match Discord font size"
							subLabel="Auto-scales local fonts to match Discord's default height so larger fonts like Inter don't look oversized."
							value={matchDiscordSize}
							onValueChange={toggleMatchDiscordSize}
						/>
					</TableRowGroup>

					<RoleSection
						fontRole="sans"
						title="Normal font (Sans serif)"
						description="Overrides Discord's main UI font (ggsans)."
						fontSet={settings?.sans ?? {}}
						matchDiscordSize={matchDiscordSize}
						useSystem={Boolean(settings?.useSystemSans)}
						onToggleSystem={toggleSystemSans}
					/>

					<RoleSection
						fontRole="mono"
						title="Monospace font"
						description="Overrides Discord's code and inline code font (ggmono / SourceCodePro)."
						fontSet={settings?.mono ?? {}}
						matchDiscordSize={matchDiscordSize}
					/>
				</Stack>
			</ScrollView>
		</Page>
	)
}
