/// <reference types="@valenced/themes-api" />

import { rm } from '@valenced/modules/native/fs'
import { buildCombinedFontPack, DefaultSettings } from './fonts'
import { pickLocalFontFile } from './picker'
import SettingsComponent from './settings'
import type { JsonStorage } from '@valenced/json-storage'
import type { ThemesApi } from '@valenced/themes-api/types'
import type { FontCut, FontRoleKey, LocalFontsSettings } from './fonts'

const GroupId = 'local-fonts'
const PackId = 'local-fonts'

let storage: JsonStorage<LocalFontsSettings> | undefined
let themesApi: ThemesApi | undefined

function currentSettings(): LocalFontsSettings {
	return {
		sans: { ...storage?.cache?.sans },
		mono: { ...storage?.cache?.mono },
		useSystemSans: Boolean(storage?.cache?.useSystemSans),
	}
}

function syncFontPack(settings: LocalFontsSettings): void {
	if (!themesApi) return
	themesApi.registerFontPack(GroupId, PackId, buildCombinedFontPack(settings))
}

export async function setUseSystemSans(enabled: boolean): Promise<void> {
	if (!storage) throw new Error('Local Fonts is not running')

	const next: LocalFontsSettings = {
		...currentSettings(),
		useSystemSans: enabled,
	}
	await storage.set(next, true)
	syncFontPack(next)
}

export async function setFontCutFromPicker(
	role: FontRoleKey,
	cut: FontCut,
): Promise<boolean> {
	if (!storage) throw new Error('Local Fonts is not running')

	const entry = await pickLocalFontFile(role, cut)
	if (!entry) return false

	const next = currentSettings()
	const previousPath = next[role][cut]?.path
	next[role][cut] = entry

	await storage.set(next, true)
	syncFontPack(next)

	if (previousPath && previousPath !== entry.path) {
		await rm(previousPath).catch(() => {})
	}
	return true
}

export async function clearFontCut(
	role: FontRoleKey,
	cut: FontCut,
): Promise<void> {
	if (!storage) throw new Error('Local Fonts is not running')

	const next = currentSettings()
	const previousPath = next[role][cut]?.path
	const { [cut]: _, ...rest } = next[role]
	next[role] = rest

	await storage.set(next, true)
	syncFontPack(next)

	if (previousPath) {
		await rm(previousPath).catch(() => {})
	}
}

export default plugin<{ jsonStorage: LocalFontsSettings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	async start(api) {
		storage = api.jsonStorage
		themesApi = api.themes

		themesApi.registerGroup(GroupId, {
			name: 'Local Fonts',
			description:
				'System font or custom .ttf / .otf files from device storage',
		})

		const saved = await storage.get()
		syncFontPack({
			sans: saved?.sans ?? {},
			mono: saved?.mono ?? {},
			useSystemSans: Boolean(saved?.useSystemSans),
		})
	},
	stop() {
		storage = undefined
		themesApi = undefined
	},
	SettingsComponent,
})
