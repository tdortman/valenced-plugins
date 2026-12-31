import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { ToastActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { ScrollView } from 'react-native'
import { formatAxesSummary } from './fonts'
import { clearFontCut, setFontCutFromPicker, setUseSystemSans } from './index'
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
	useSystem,
	onToggleSystem,
}: {
	fontRole: FontRoleKey
	title: string
	description: string
	fontSet: RoleFontSet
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
					const axesSummary = formatAxesSummary(entry?.axes)
					const subLabel = entry
						? axesSummary
							? `${entry.name} · ${axesSummary}`
							: entry.name
						: hint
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
	const { Stack, TableRow, TableRowGroup } = Design
	const settings = storage.use()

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
					</TableRowGroup>

					<RoleSection
						fontRole="sans"
						title="Normal font (Sans serif)"
						description="Overrides Discord's main UI font (ggsans)."
						fontSet={settings?.sans ?? {}}
						useSystem={Boolean(settings?.useSystemSans)}
						onToggleSystem={toggleSystemSans}
					/>

					<RoleSection
						fontRole="mono"
						title="Monospace font"
						description="Overrides Discord's code and inline code font (ggmono / SourceCodePro)."
						fontSet={settings?.mono ?? {}}
					/>
				</Stack>
			</ScrollView>
		</Page>
	)
}
