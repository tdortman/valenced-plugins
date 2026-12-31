import {
	ActionSheetActionCreators,
	ToastActionCreators,
} from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { Stores } from '@valenced/discord/flux'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { callNativeMethodSync } from '@valenced/modules/native'
import { instead } from '@valenced/patcher'
import { useMemo } from 'react'
import { Text as RNText, StyleSheet, View } from 'react-native'
import { resolveActiveShikiTheme } from './storage'
import {
	buildNativeViewerPayload,
	coalesceStyledRuns,
	extractJsonPalette,
	tokenizeJson,
} from './theme'
import type { DiscordModules } from '@valenced/discord/types'
import type { ComponentType } from 'react'
import type { JsonThemePalette, StyledRun } from './theme'

declare module '@valenced/modules/native' {
	interface NativeMethods {
		'com.tdortman.shiki.openViewer': [[json: string], boolean]
	}
}

type ThemeStore = DiscordModules.Flux.Store<{
	theme: 'light' | 'dark' | 'darker' | 'midnight'
}>

const ViewRawSheetKey = 'hawkff.view-raw'
const MaxHighlightLength = 50_000

const styles = StyleSheet.create({
	container: {
		paddingHorizontal: 16,
	},
	codeBox: {
		borderRadius: 12,
		padding: 12,
	},
	codeText: {
		fontFamily: 'ggmono-Normal',
		fontSize: 12,
		lineHeight: 18,
	},
})

function HighlightedMessageDetails({ json }: { json: string }) {
	const { BottomSheet, BottomSheetTitleHeader, Button, Stack } = Design
	const polarity =
		(Stores.ThemeStore as ThemeStore).theme === 'light' ? 'light' : 'dark'

	const { palette, runs } = useMemo(() => {
		const theme = resolveActiveShikiTheme(polarity)
		const resolved = extractJsonPalette(theme, polarity)
		const styled =
			json.length <= MaxHighlightLength
				? coalesceStyledRuns(tokenizeJson(json), resolved)
				: null
		return { palette: resolved, runs: styled }
	}, [json, polarity])

	return (
		<BottomSheet
			scrollable
			header={<BottomSheetTitleHeader title="Message JSON" />}
		>
			<Stack spacing={16} style={styles.container}>
				<Button
					text="Copy JSON"
					variant="secondary"
					onPress={() => {
						Clipboard.setString(json)
						ToastActionCreators.open('MESSAGE_JSON_COPIED', {
							variant: 'success',
							text: 'Message JSON copied.',
						})
					}}
				/>
				<View style={[styles.codeBox, { backgroundColor: palette.bg }]}>
					<RNText selectable style={[styles.codeText, { color: palette.fg }]}>
						{runs
							? runs.map((run, index) => (
									<RNText
										key={`${index}:${run.text.length}`}
										style={{
											color: run.style.color ?? palette.fg,
											fontWeight: run.style.bold ? 'bold' : undefined,
											fontStyle: run.style.italic ? 'italic' : undefined,
											textDecorationLine: run.style.underline
												? 'underline'
												: undefined,
										}}
									>
										{run.text}
									</RNText>
								))
							: json}
					</RNText>
				</View>
			</Stack>
		</BottomSheet>
	)
}

function tryOpenNativeViewer(
	json: string,
	palette: JsonThemePalette,
	runs: StyledRun[] | null,
): boolean {
	try {
		const payload = buildNativeViewerPayload(
			'Message JSON',
			json,
			palette,
			runs,
		)
		return Boolean(
			callNativeMethodSync('com.tdortman.shiki.openViewer', [payload]),
		)
	} catch {
		return false
	}
}

export function patchViewRaw(isEnabled: () => boolean): () => void {
	return instead(ActionSheetActionCreators, 'openLazy', (args, orig) => {
		const sheetProps = args[2]
		if (
			isEnabled() &&
			args[1] === ViewRawSheetKey &&
			sheetProps &&
			typeof sheetProps === 'object' &&
			'json' in sheetProps &&
			typeof sheetProps.json === 'string'
		) {
			const json = sheetProps.json
			const polarity =
				(Stores.ThemeStore as ThemeStore).theme === 'light' ? 'light' : 'dark'
			const theme = resolveActiveShikiTheme(polarity)
			const palette = extractJsonPalette(theme, polarity)
			const runs =
				json.length <= MaxHighlightLength
					? coalesceStyledRuns(tokenizeJson(json), palette)
					: null

			if (tryOpenNativeViewer(json, palette, runs)) {
				ActionSheetActionCreators.hideActionSheet()
				return
			}

			args[0] = Promise.resolve({
				default: HighlightedMessageDetails as ComponentType<unknown>,
			})
		}
		return orig(...args)
	})
}
