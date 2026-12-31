import { existsSync } from '@valenced/modules/native/fs'
import SettingsComponent from './settings'
import {
	activateInShikiStorage,
	customThemeFilePath,
	deleteCustomThemeFile,
	fetchCustomThemeFromUrl,
	pickCustomThemeFromDevice,
	readOwnSettingsSync,
	restoreInShikiStorage,
	saveCustomThemeFile,
	setRawReadFileSync,
	shikiAssetsDir,
} from './storage'
import { DefaultSettings, patchShikiIndexJson } from './theme'
import { patchViewRaw } from './viewRaw'
import type { JsonStorage } from '@valenced/json-storage'
import type { UnscopedPreInitPluginApi } from '@valenced/plugins/types'
import type { ShikiCustomThemesSettings, ThemePolarity } from './theme'

let storage: JsonStorage<ShikiCustomThemesSettings> | undefined
let requireReloadFn: (() => void) | undefined
let restoreFs: (() => void) | undefined

function installFsInterceptor(unscoped: UnscopedPreInitPluginApi): () => void {
	if (restoreFs) return restoreFs

	const native = unscoped.modules.native as {
		fs: typeof unscoped.modules.native.fs
	}
	const originalFs = native.fs
	const originalReadFileSync = originalFs.readFileSync
	setRawReadFileSync(originalReadFileSync)

	const assetsDir = shikiAssetsDir()
	const indexPath = `${assetsDir}/index.json`
	const darkThemePath = `${assetsDir}/themes/custom-dark.json`
	const lightThemePath = `${assetsDir}/themes/custom-light.json`

	const patchedReadFileSync = (path: string): string => {
		if (path === indexPath) {
			const rawIndex = originalReadFileSync(path)
			const settings = storage?.cache ?? readOwnSettingsSync()
			return patchShikiIndexJson(rawIndex, settings)
		}
		if (path === darkThemePath) {
			const local = customThemeFilePath('dark')
			if (existsSync(local)) return originalReadFileSync(local)
		}
		if (path === lightThemePath) {
			const local = customThemeFilePath('light')
			if (existsSync(local)) return originalReadFileSync(local)
		}
		return originalReadFileSync(path)
	}

	native.fs = {
		...originalFs,
		readFileSync: patchedReadFileSync,
	}

	restoreFs = () => {
		native.fs = originalFs
		setRawReadFileSync(null)
		restoreFs = undefined
	}

	return restoreFs
}

function readCurrent(): ShikiCustomThemesSettings {
	return {
		...DefaultSettings,
		...storage?.cache,
	}
}

export async function loadCustomThemeFromUrl(
	polarity: ThemePolarity,
	rawUrl: string,
): Promise<string> {
	if (!storage) throw new Error('Shiki Custom Themes is not running.')

	const { theme, label, url } = await fetchCustomThemeFromUrl(rawUrl, polarity)
	await saveCustomThemeFile(polarity, theme)

	const current = readCurrent()
	const previousTheme =
		(await activateInShikiStorage(polarity)) ?? current[polarity]?.previousTheme

	await storage.set(
		{
			...current,
			[polarity]: { label, url, previousTheme },
		},
		true,
	)
	requireReloadFn?.()
	return label
}

export async function loadCustomThemeFromDevice(
	polarity: ThemePolarity,
): Promise<string | null> {
	if (!storage) throw new Error('Shiki Custom Themes is not running.')

	const picked = await pickCustomThemeFromDevice(polarity)
	if (!picked) return null

	await saveCustomThemeFile(polarity, picked.theme)

	const current = readCurrent()
	const previousTheme =
		(await activateInShikiStorage(polarity)) ?? current[polarity]?.previousTheme

	await storage.set(
		{
			...current,
			[polarity]: {
				label: picked.label,
				sourceName: picked.sourceName,
				previousTheme,
			},
		},
		true,
	)
	requireReloadFn?.()
	return picked.label
}

export async function clearCustomTheme(polarity: ThemePolarity): Promise<void> {
	if (!storage) throw new Error('Shiki Custom Themes is not running.')

	const current = readCurrent()
	const previousTheme = current[polarity]?.previousTheme
	await deleteCustomThemeFile(polarity)
	await restoreInShikiStorage(polarity, previousTheme)

	const { [polarity]: _, ...rest } = current
	await storage.set(rest, true)
	requireReloadFn?.()
}

export default plugin<{ jsonStorage: ShikiCustomThemesSettings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	preInit({ cleanup, unscoped }) {
		cleanup(installFsInterceptor(unscoped))
	},
	start({ cleanup, jsonStorage, plugin: self, unscoped }) {
		storage = jsonStorage
		requireReloadFn = () => self.requireReload()
		if (!restoreFs) cleanup(installFsInterceptor(unscoped))
		cleanup(patchViewRaw(() => storage?.cache?.highlightViewRaw ?? true))
	},
	stop() {
		storage = undefined
		requireReloadFn = undefined
	},
	SettingsComponent,
})
