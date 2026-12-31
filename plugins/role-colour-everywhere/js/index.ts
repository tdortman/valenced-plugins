import { installPatches } from './patches'
import SettingsComponent from './settings'
import { DefaultSettings } from './types'
import type { RoleColourSettings } from './types'

export default plugin<{ jsonStorage: RoleColourSettings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	start({ cleanup, jsonStorage, plugin }) {
		const getSettings = (): RoleColourSettings => ({
			...DefaultSettings,
			...jsonStorage.cache,
		})

		installPatches(getSettings, plugin.reportError, cleanup)
	},
	SettingsComponent,
})
