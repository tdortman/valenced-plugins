/// <reference types="@valenced/themes-api" />

import { rm } from '@valenced/modules/native/fs'
import { buildCombinedFontPack, DefaultSettings } from './fonts'
import { ensureNormalizedFontEntry, pickLocalFontFile } from './picker'
import SettingsComponent from './settings'
import type { JsonStorage } from '@valenced/json-storage'
import type { ThemesApi } from '@valenced/themes-api/types'
import type {
	FontCut,
	FontFileEntry,
	FontRoleKey,
	LocalFontsSettings,
} from './fonts'

const GroupId = 'local-fonts'
const PackId = 'local-fonts'
const AllCuts: ReadonlyArray<FontCut> = [
	'regular',
	'bold',
	'italic',
	'boldItalic',
]

let storage: JsonStorage<LocalFontsSettings> | undefined
let themesApi: ThemesApi | undefined

function currentSettings(): LocalFontsSettings {
	return {
		sans: { ...storage?.cache?.sans },
		mono: { ...storage?.cache?.mono },
		useSystemSans: Boolean(storage?.cache?.useSystemSans),
		matchDiscordSize: storage?.cache?.matchDiscordSize ?? true,
	}
}

function syncFontPack(settings: LocalFontsSettings): void {
	if (!themesApi) return
	themesApi.registerFontPack(GroupId, PackId, buildCombinedFontPack(settings))
}

async function removeEntryFiles(
	entry: FontFileEntry | undefined,
	keep?: FontFileEntry,
): Promise<void> {
	if (!entry) return
	const keepPaths = new Set([keep?.path, keep?.normalizedPath].filter(Boolean))
	for (const p of [entry.path, entry.normalizedPath]) {
		if (p && !keepPaths.has(p)) await rm(p).catch(() => {})
	}
}

async function normalizeConfiguredFonts(
	settings: LocalFontsSettings,
): Promise<{ settings: LocalFontsSettings; changed: boolean }> {
	let changed = false
	const next: LocalFontsSettings = {
		...settings,
		sans: { ...settings.sans },
		mono: { ...settings.mono },
	}

	for (const role of ['sans', 'mono'] as const) {
		for (const cut of AllCuts) {
			const entry = next[role][cut]
			if (!entry) continue
			const updated = await ensureNormalizedFontEntry(role, cut, entry)
			if (updated !== entry) {
				next[role][cut] = updated
				changed = true
			}
		}
	}

	return { settings: next, changed }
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

export async function setMatchDiscordSize(enabled: boolean): Promise<void> {
	if (!storage) throw new Error('Local Fonts is not running')

	let next: LocalFontsSettings = {
		...currentSettings(),
		matchDiscordSize: enabled,
	}
	if (enabled) {
		const normalized = await normalizeConfiguredFonts(next)
		next = normalized.settings
	}
	await storage.set(next, true)
	syncFontPack(next)
}

export async function setFontCutFromPicker(
	role: FontRoleKey,
	cut: FontCut,
): Promise<boolean> {
	if (!storage) throw new Error('Local Fonts is not running')

	const matchSize = currentSettings().matchDiscordSize ?? true
	const entry = await pickLocalFontFile(role, cut, matchSize)
	if (!entry) return false

	const next = currentSettings()
	const previous = next[role][cut]
	next[role][cut] = entry

	await storage.set(next, true)
	syncFontPack(next)

	await removeEntryFiles(previous, entry)
	return true
}

export async function clearFontCut(
	role: FontRoleKey,
	cut: FontCut,
): Promise<void> {
	if (!storage) throw new Error('Local Fonts is not running')

	const next = currentSettings()
	const previous = next[role][cut]
	const { [cut]: _, ...rest } = next[role]
	next[role] = rest

	await storage.set(next, true)
	syncFontPack(next)

	await removeEntryFiles(previous)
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
		const initial: LocalFontsSettings = {
			sans: saved?.sans ?? {},
			mono: saved?.mono ?? {},
			useSystemSans: Boolean(saved?.useSystemSans),
			matchDiscordSize: saved?.matchDiscordSize ?? true,
		}
		syncFontPack(initial)

		if (initial.matchDiscordSize) {
			const { settings: normalized, changed } =
				await normalizeConfiguredFonts(initial)
			if (changed && storage) {
				await storage.set(normalized, true)
				syncFontPack(normalized)
			}
		}
	},
	stop() {
		storage = undefined
		themesApi = undefined
	},
	SettingsComponent,
})
