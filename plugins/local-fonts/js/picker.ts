import { FileModule } from '@valenced/discord/native'
import { TurboModuleRegistry } from 'react-native'
import {
	decodeBase64,
	fontExtensionOf,
	isSupportedFontFile,
	parseFontAxes,
	uriToFilePath,
} from './fonts'
import type { TurboModule } from 'react-native'
import type { FontAxes, FontCut, FontFileEntry, FontRoleKey } from './fonts'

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

async function detectVariableAxes(path: string): Promise<FontAxes | undefined> {
	try {
		const encoded = await FileModule.readFile(path, 'base64')
		return parseFontAxes(decodeBase64(encoded)) ?? undefined
	} catch {
		return undefined
	}
}

/**
 * Opens Android's system file picker for a `.ttf`/`.otf` file, copies it into Discord's persistent documents directory,
 * and inspects its OpenType `fvar` table to auto-detect variable font axes.
 * Returns `null` if the user cancels.
 */
export async function pickLocalFontFile(
	role: FontRoleKey,
	cut: FontCut,
): Promise<FontFileEntry | null> {
	const picker =
		TurboModuleRegistry.get<NativeDocumentPickerModule>('RNDocumentPicker')
	if (!picker) throw new Error('Document picker is unavailable in this build')

	let picked: PickResultItem[]
	try {
		// Android file managers assign inconsistent MIME types to .ttf/.otf files, so allow all files and validate the extension.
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

	const originalName = item.name?.trim() || `${role}-${cut}.ttf`
	if (!isSupportedFontFile(originalName)) {
		throw new Error('Please choose a .ttf or .otf font file.')
	}

	const ext = fontExtensionOf(originalName)
	const storedFileName = `local-fonts-${role}-${cut}-${Date.now()}${ext}`
	const [copy] = await picker.keepLocalCopy({
		destination: 'documentDirectory',
		files: [{ uri: item.uri, fileName: storedFileName }],
	})

	if (copy?.status !== 'success' || !copy.localUri) {
		throw new Error(copy?.copyError || 'Failed to copy font file')
	}

	const path = uriToFilePath(copy.localUri)
	const axes = await detectVariableAxes(path)

	return {
		name: originalName,
		path,
		...(axes ? { axes } : {}),
	}
}
