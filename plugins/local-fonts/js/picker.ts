import { FileModule } from '@valenced/discord/native'
import { exists } from '@valenced/modules/native/fs'
import { TurboModuleRegistry } from 'react-native'
import {
	decodeBase64,
	encodeBase64,
	fontExtensionOf,
	isSupportedFontFile,
	normalizeFontSize,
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

async function readFontBytes(path: string): Promise<Uint8Array | null> {
	try {
		const encoded = await FileModule.readFile(path, 'base64')
		return decodeBase64(encoded)
	} catch {
		return null
	}
}

async function writeNormalizedCopy(
	bytes: Uint8Array,
	role: FontRoleKey,
	cut: FontCut,
	fileName: string,
): Promise<{ normalizedPath?: string; normalizedScale: number }> {
	const normalized = normalizeFontSize(bytes, role)
	if (!normalized) return { normalizedScale: 1 }

	const ext = fontExtensionOf(fileName)
	const outName = `local-fonts-${role}-${cut}-norm-${Date.now()}${ext}`
	const written = await FileModule.writeFile(
		'documents',
		outName,
		encodeBase64(normalized.bytes),
		'base64',
	)
	return {
		normalizedPath: uriToFilePath(written),
		normalizedScale: normalized.scale,
	}
}

/**
 * Ensures an existing font entry has a size-matched copy on disk when needed.
 * Returns the original entry unchanged if already checked and present.
 */
export async function ensureNormalizedFontEntry(
	role: FontRoleKey,
	cut: FontCut,
	entry: FontFileEntry,
): Promise<FontFileEntry> {
	if (entry.normalizedScale !== undefined) {
		if (!entry.normalizedPath || (await exists(entry.normalizedPath))) {
			return entry
		}
	}

	const bytes = await readFontBytes(entry.path)
	if (!bytes) return entry

	try {
		const result = await writeNormalizedCopy(bytes, role, cut, entry.name)
		const { normalizedPath: _prevPath, ...base } = entry
		return {
			...base,
			...(result.normalizedPath
				? { normalizedPath: result.normalizedPath }
				: {}),
			normalizedScale: result.normalizedScale,
		}
	} catch {
		return entry
	}
}

/**
 * Opens Android's system file picker for a `.ttf`/`.otf` file, copies it into Discord's persistent documents directory,
 * inspects its OpenType `fvar` table for variable axes, and optionally writes a size-matched copy.
 * Returns `null` if the user cancels.
 */
export async function pickLocalFontFile(
	role: FontRoleKey,
	cut: FontCut,
	matchDiscordSize = true,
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
	const bytes = await readFontBytes(path)
	const axes: FontAxes | undefined = bytes
		? (parseFontAxes(bytes) ?? undefined)
		: undefined

	let normalizedPath: string | undefined
	let normalizedScale: number | undefined
	if (matchDiscordSize && bytes) {
		try {
			const result = await writeNormalizedCopy(bytes, role, cut, originalName)
			normalizedPath = result.normalizedPath
			normalizedScale = result.normalizedScale
		} catch {
			// Fall back to the original font file if writing the scaled copy fails.
		}
	}

	return {
		name: originalName,
		path,
		...(axes ? { axes } : {}),
		...(normalizedPath ? { normalizedPath } : {}),
		...(normalizedScale !== undefined ? { normalizedScale } : {}),
	}
}
