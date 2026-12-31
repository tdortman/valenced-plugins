import { FileModule } from '@valenced/discord/native'
import {
	existsSync,
	readFileSync,
	rm,
	writeFile,
} from '@valenced/modules/native/fs'
import {
	pluginDistDirFor,
	pluginStorageDirFor,
} from '@valenced/plugins/constants'
import { TurboModuleRegistry } from 'react-native'
import {
	customThemeIdFor,
	labelFromSourceName,
	mergeIncludedTheme,
	normaliseShikiTheme,
	normaliseThemeUrl,
	parseThemeJson,
} from './theme'
import type { TurboModule } from 'react-native'
import type {
	NormalisedShikiTheme,
	ShikiCustomThemesSettings,
	ThemePolarity,
} from './theme'

export const PluginId = 'com.tdortman.shiki-custom-themes'
export const ShikiPluginId = 'palmdevs.shiki-codeblocks'

const ShikiDefaults: Record<ThemePolarity, string> = {
	dark: 'github-dark-default',
	light: 'github-light-default',
}

/** Boxed ref to the unpatched `readFileSync` so the bundler never aliases it back to the patched `fs` export. */
const rawReadFileSyncRef: { current: ((path: string) => string) | null } = {
	current: null,
}

export function setRawReadFileSync(
	fn: ((path: string) => string) | null,
): void {
	rawReadFileSyncRef.current = fn
}

function readTextSync(path: string): string {
	return rawReadFileSyncRef.current
		? rawReadFileSyncRef.current(path)
		: readFileSync(path)
}

export function myStorageDir(): string {
	return pluginStorageDirFor(PluginId)
}

export function shikiAssetsDir(): string {
	return `${pluginDistDirFor(ShikiPluginId)}/assets/shiki`
}

export function customThemeFilePath(polarity: ThemePolarity): string {
	return `${myStorageDir()}/${customThemeIdFor(polarity)}.json`
}

function shikiStoragePath(): string {
	return `${pluginStorageDirFor(ShikiPluginId)}/storage.json`
}

export function readOwnSettingsSync(): Partial<ShikiCustomThemesSettings> {
	const path = `${myStorageDir()}/storage.json`
	if (!existsSync(path)) return {}
	try {
		return JSON.parse(readTextSync(path)) as Partial<ShikiCustomThemesSettings>
	} catch {
		return {}
	}
}

function readShikiSettingsSync(): Record<string, unknown> {
	const path = shikiStoragePath()
	if (!existsSync(path)) return {}
	try {
		const parsed = JSON.parse(readTextSync(path))
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: {}
	} catch {
		return {}
	}
}

/**
 * Selects our custom theme in `palmdevs.shiki-codeblocks`'s storage and returns the previously selected theme ID.
 */
export async function activateInShikiStorage(
	polarity: ThemePolarity,
): Promise<string | undefined> {
	const shiki = readShikiSettingsSync()
	const id = customThemeIdFor(polarity)
	const existing =
		typeof shiki[polarity] === 'string' ? shiki[polarity] : undefined
	const previousTheme = existing && existing !== id ? existing : undefined
	await writeFile(
		shikiStoragePath(),
		JSON.stringify({ ...shiki, [polarity]: id }),
	)
	return previousTheme
}

/**
 * Restores the previous built-in theme in `palmdevs.shiki-codeblocks`'s storage if our custom theme is active.
 */
export async function restoreInShikiStorage(
	polarity: ThemePolarity,
	previousTheme?: string,
): Promise<void> {
	const shiki = readShikiSettingsSync()
	if (shiki[polarity] !== customThemeIdFor(polarity)) return
	const next = previousTheme || ShikiDefaults[polarity]
	await writeFile(
		shikiStoragePath(),
		JSON.stringify({ ...shiki, [polarity]: next }),
	)
}

export async function saveCustomThemeFile(
	polarity: ThemePolarity,
	theme: NormalisedShikiTheme,
): Promise<void> {
	await writeFile(customThemeFilePath(polarity), JSON.stringify(theme))
}

export async function deleteCustomThemeFile(
	polarity: ThemePolarity,
): Promise<void> {
	await rm(customThemeFilePath(polarity)).catch(() => {})
}

/**
 * Resolves the currently active Shiki theme JSON object (custom or built-in) for View Raw highlighting.
 * Returns `null` when Shiki is set to `'discord'` or the theme file cannot be read.
 */
export function resolveActiveShikiTheme(
	polarity: ThemePolarity,
): Record<string, unknown> | null {
	const shiki = readShikiSettingsSync()
	const activeName =
		typeof shiki[polarity] === 'string'
			? shiki[polarity]
			: ShikiDefaults[polarity]

	if (activeName === 'discord') return null

	const path =
		activeName === 'custom-dark' || activeName === 'custom-light'
			? `${myStorageDir()}/${activeName}.json`
			: `${shikiAssetsDir()}/themes/${activeName}.json`

	if (!existsSync(path)) return null
	try {
		return JSON.parse(readTextSync(path)) as Record<string, unknown>
	} catch {
		return null
	}
}

async function fetchJsonRecursive(
	url: string,
	depth: number,
	seen: Set<string>,
): Promise<Record<string, unknown>> {
	if (seen.has(url)) return {}
	seen.add(url)

	const res = await fetch(url)
	if (!res.ok) {
		throw new Error(`HTTP ${res.status} fetching theme`)
	}
	const parsed = parseThemeJson(await res.text())

	if (typeof parsed.include === 'string' && depth < 2) {
		const baseUrl = new URL(parsed.include, url).toString()
		const base = await fetchJsonRecursive(baseUrl, depth + 1, seen)
		return mergeIncludedTheme(base, parsed)
	}

	return parsed
}

export async function fetchCustomThemeFromUrl(
	rawUrl: string,
	polarity: ThemePolarity,
): Promise<{ theme: NormalisedShikiTheme; label: string; url: string }> {
	const url = normaliseThemeUrl(rawUrl)
	const parsed = await fetchJsonRecursive(url, 0, new Set())
	const { theme, label } = normaliseShikiTheme(
		parsed,
		polarity,
		labelFromSourceName(url),
	)
	return { theme, label, url }
}

interface PickResultItem {
	uri: string
	name?: string | null
}

interface LocalCopyResult {
	status: 'success' | 'error'
	localUri?: string
	copyError?: string
}

interface NativeDocumentPickerModule extends TurboModule {
	pick(options: {
		mode: 'import'
		allowMultiSelection: boolean
		allowVirtualFiles: boolean
		type: string[]
	}): Promise<PickResultItem[]>
	keepLocalCopy(options: {
		destination: 'documentDirectory' | 'cachesDirectory'
		files: Array<{ uri: string; fileName: string }>
	}): Promise<LocalCopyResult[]>
}

function isCanceled(error: unknown): boolean {
	return (
		typeof error === 'object' &&
		error !== null &&
		'code' in error &&
		error.code === 'OPERATION_CANCELED'
	)
}

export async function pickCustomThemeFromDevice(
	polarity: ThemePolarity,
): Promise<{
	theme: NormalisedShikiTheme
	label: string
	sourceName: string
} | null> {
	const picker =
		TurboModuleRegistry.get<NativeDocumentPickerModule>('RNDocumentPicker')
	if (!picker) throw new Error('Document picker is unavailable in this build.')

	let picked: PickResultItem[]
	try {
		picked = await picker.pick({
			mode: 'import',
			allowMultiSelection: false,
			allowVirtualFiles: false,
			type: ['*/*'],
		})
	} catch (error) {
		if (isCanceled(error)) return null
		throw error
	}

	const item = picked?.[0]
	if (!item?.uri) return null

	const fileName = item.name?.trim() || `${polarity}-theme.json`
	if (!/\.jsonc?$/i.test(fileName)) {
		throw new Error('Please choose a .json or .jsonc VS Code theme file.')
	}

	const [copy] = await picker.keepLocalCopy({
		destination: 'cachesDirectory',
		files: [{ uri: item.uri, fileName: `shiki-theme-${Date.now()}.json` }],
	})
	if (copy?.status !== 'success' || !copy.localUri) {
		throw new Error(copy?.copyError || 'Failed to read theme file.')
	}

	const tempPath = decodeURI(copy.localUri.replace(/^file:\/\//, ''))
	try {
		const content = await FileModule.readFile(tempPath, 'utf8')
		const parsed = parseThemeJson(content)
		const { theme, label } = normaliseShikiTheme(
			parsed,
			polarity,
			labelFromSourceName(fileName),
		)
		return { theme, label, sourceName: fileName }
	} finally {
		await rm(tempPath).catch(() => {})
	}
}
