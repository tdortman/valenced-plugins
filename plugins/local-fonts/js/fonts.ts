import type {
	FontPackDefinition,
	FontVariant,
} from '@valenced/themes-api/types'

export type FontRoleKey = 'sans' | 'mono'
export type FontCut = 'regular' | 'bold' | 'italic' | 'boldItalic'

export interface AxisRange {
	min: number
	default: number
	max: number
}

export type FontAxes = Record<string, AxisRange>

export interface FontFileEntry {
	name: string
	path: string
	/** Detected OpenType `fvar` variation axes when the picked file is a variable font. */
	axes?: FontAxes
}

export type RoleFontSet = Partial<Record<FontCut, FontFileEntry>>

export interface LocalFontsSettings {
	sans: RoleFontSet
	mono: RoleFontSet
	useSystemSans?: boolean
}

export const DefaultSettings: LocalFontsSettings = {
	sans: {},
	mono: {},
	useSystemSans: false,
}

const SansFamilies: ReadonlyArray<readonly [name: string, weight: number]> = [
	['ggsans-Normal', 400],
	['ggsans-Medium', 500],
	['ggsans-Semibold', 600],
	['ggsans-Bold', 700],
	['ggsans-ExtraBold', 800],
]

const MonoFamilies: ReadonlyArray<readonly [name: string, weight: number]> = [
	['ggmono-Normal', 400],
	['ggmono-Medium', 500],
	['ggmono-Semibold', 600],
	['ggmono-Bold', 700],
	['ggmono-ExtraBold', 800],
	['SourceCodePro-Normal', 400],
	['SourceCodePro-Medium', 500],
	['SourceCodePro-Semibold', 600],
	['SourceCodePro-Bold', 700],
]

const SfntTrueType = 0x00010000
const SfntOpenType = 0x4f54544f // 'OTTO'
const SfntAppleTrue = 0x74727565 // 'true'
const FvarTag = 0x66766172 // 'fvar'

const Base64Alphabet =
	'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const Base64Table = new Int8Array(128).fill(-1)
for (let i = 0; i < Base64Alphabet.length; i++) {
	Base64Table[Base64Alphabet.charCodeAt(i)] = i
}

/** Pure-JS base64 decoder that ignores whitespace and does not depend on global `atob` (Hermes-safe). */
export function decodeBase64(encoded: string): Uint8Array {
	const out = new Uint8Array(Math.floor((encoded.length * 3) / 4))
	let outIdx = 0
	let buf = 0
	let bits = 0
	for (let i = 0; i < encoded.length; i++) {
		const code = encoded.charCodeAt(i)
		if (code === 61) break // '=' padding
		if (code >= 128) continue
		const val = Base64Table[code]
		if (val < 0) continue
		buf = (buf << 6) | val
		bits += 6
		if (bits >= 8) {
			bits -= 8
			out[outIdx++] = (buf >>> bits) & 0xff
			buf &= (1 << bits) - 1
		}
	}
	return out.subarray(0, outIdx)
}

export function isSupportedFontFile(fileName: string): boolean {
	return /\.(?:ttf|otf)$/i.test(fileName.trim())
}

export function fontExtensionOf(fileName: string): '.ttf' | '.otf' {
	return /\.otf$/i.test(fileName.trim()) ? '.otf' : '.ttf'
}

export function uriToFilePath(uri: string): string {
	return decodeURI(uri.replace(/^file:\/\//, ''))
}

export function displayFontName(fileName: string): string {
	return fileName.replace(/\.(?:ttf|otf)$/i, '')
}

/**
 * Parses OpenType `fvar` variation axes from a `.ttf` / `.otf` binary buffer.
 * Returns `null` for static fonts or unrecognized headers.
 */
export function parseFontAxes(bytes: Uint8Array): FontAxes | null {
	if (bytes.byteLength < 12) return null
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

	const version = view.getUint32(0, false)
	if (
		version !== SfntTrueType &&
		version !== SfntOpenType &&
		version !== SfntAppleTrue
	) {
		return null
	}

	const numTables = view.getUint16(4, false)
	if (12 + numTables * 16 > bytes.byteLength) return null

	let fvarOffset = -1
	let fvarLength = 0
	for (let i = 0; i < numTables; i++) {
		const record = 12 + i * 16
		if (view.getUint32(record, false) === FvarTag) {
			fvarOffset = view.getUint32(record + 8, false)
			fvarLength = view.getUint32(record + 12, false)
			break
		}
	}

	if (fvarOffset < 0 || fvarLength < 16 || fvarOffset + 16 > bytes.byteLength) {
		return null
	}
	if (view.getUint16(fvarOffset, false) !== 1) return null

	const axesArrayOffset = view.getUint16(fvarOffset + 4, false)
	const axisCount = view.getUint16(fvarOffset + 8, false)
	const axisSize = view.getUint16(fvarOffset + 10, false)
	if (axesArrayOffset < 16 || axisCount === 0 || axisSize < 20) return null

	const axesStart = fvarOffset + axesArrayOffset
	if (axesStart + axisCount * axisSize > bytes.byteLength) return null

	const axes: FontAxes = {}
	for (let i = 0; i < axisCount; i++) {
		const pos = axesStart + i * axisSize
		let tag = ''
		for (let j = 0; j < 4; j++) {
			const ch = bytes[pos + j]
			if (ch < 0x20 || ch > 0x7e || ch === 0x27) {
				tag = ''
				break
			}
			tag += String.fromCharCode(ch)
		}
		if (!tag) continue
		const min = view.getInt32(pos + 4, false) / 65536
		const def = view.getInt32(pos + 8, false) / 65536
		const max = view.getInt32(pos + 12, false) / 65536
		if (
			Number.isFinite(min) &&
			Number.isFinite(def) &&
			Number.isFinite(max) &&
			min <= max
		) {
			axes[tag] = { min, default: def, max }
		}
	}

	return Object.keys(axes).length > 0 ? axes : null
}

export function formatAxesSummary(axes?: FontAxes): string | null {
	if (!axes) return null
	const parts: string[] = []
	for (const tag of ['wght', 'slnt', 'ital']) {
		const range = axes[tag]
		if (!range) continue
		const min = Math.round(range.min * 10) / 10
		const max = Math.round(range.max * 10) / 10
		parts.push(`${tag} ${min}–${max}`)
	}
	if (!parts.length) {
		for (const tag of Object.keys(axes)) parts.push(tag)
	}
	return parts.length ? `Variable (${parts.join(', ')})` : null
}

function variantAxesFor(
	entry: FontFileEntry,
	weight: number,
	synthesizeItalic: boolean,
): Record<string, number> | undefined {
	const meta = entry.axes
	if (!meta) return undefined

	const out: Record<string, number> = {}
	if (meta.wght) {
		out.wght = Math.min(meta.wght.max, Math.max(meta.wght.min, weight))
	}

	if (synthesizeItalic) {
		if (meta.ital && meta.ital.max > meta.ital.min) {
			out.ital = meta.ital.max
		} else if (meta.slnt && meta.slnt.max > meta.slnt.min) {
			// Negative slant is italic in OpenType (e.g. Google Sans Flex uses -10).
			out.slnt =
				meta.slnt.min < 0 ? Math.max(meta.slnt.min, -10) : meta.slnt.max
		}
	}

	return Object.keys(out).length > 0 ? out : undefined
}

function canSynthesizeItalic(entry: FontFileEntry): boolean {
	const meta = entry.axes
	if (!meta) return false
	return (
		(meta.ital != null && meta.ital.max > meta.ital.min) ||
		(meta.slnt != null && meta.slnt.max > meta.slnt.min)
	)
}

function buildRoleFamilies(
	set: RoleFontSet,
	familyWeights: ReadonlyArray<readonly [name: string, weight: number]>,
): Record<string, FontVariant[]> {
	const regular = set.regular
	if (!regular?.path) return {}

	const bold = set.bold ?? regular
	const italic = set.italic
	const boldItalic = set.boldItalic ?? italic

	const families: Record<string, FontVariant[]> = {}
	for (const [family, weight] of familyWeights) {
		const isHeavy = weight >= 600
		const uprightEntry = isHeavy ? bold : regular
		const uprightAxes = variantAxesFor(uprightEntry, weight, false)

		const variants: FontVariant[] = [
			{
				path: uprightEntry.path,
				weight,
				italic: false,
				...(uprightAxes ? { axes: uprightAxes } : {}),
			},
		]

		const explicitItalic = isHeavy ? boldItalic : italic
		if (explicitItalic?.path) {
			const italicAxes = variantAxesFor(explicitItalic, weight, false)
			variants.push({
				path: explicitItalic.path,
				weight,
				italic: true,
				...(italicAxes ? { axes: italicAxes } : {}),
			})
		} else if (canSynthesizeItalic(uprightEntry)) {
			const synthAxes = variantAxesFor(uprightEntry, weight, true)
			variants.push({
				path: uprightEntry.path,
				weight,
				italic: true,
				...(synthAxes ? { axes: synthAxes } : {}),
			})
		}

		families[family] = variants
	}

	return families
}

export function buildSansFamilies(
	set: RoleFontSet,
	useSystem = false,
): FontPackDefinition['families'] {
	if (useSystem) {
		const families: FontPackDefinition['families'] = {}
		for (const [family] of SansFamilies) families[family] = 'system-ui'
		return families
	}
	return buildRoleFamilies(set, SansFamilies)
}

export function buildMonoFamilies(
	set: RoleFontSet,
): Record<string, FontVariant[]> {
	return buildRoleFamilies(set, MonoFamilies)
}

export function buildCombinedFontPack(
	settings: LocalFontsSettings,
): FontPackDefinition {
	const sans = buildSansFamilies(settings.sans, Boolean(settings.useSystemSans))
	const mono = buildMonoFamilies(settings.mono)
	const families: FontPackDefinition['families'] = { ...sans, ...mono }

	const sansLabel = settings.useSystemSans
		? 'System'
		: settings.sans.regular?.path
			? displayFontName(settings.sans.regular.name)
			: undefined
	const monoLabel = settings.mono.regular?.path
		? displayFontName(settings.mono.regular.name)
		: undefined

	if (sansLabel && monoLabel) {
		return {
			name: `${sansLabel} + ${monoLabel}`,
			description: `Sans: ${sansLabel} · Mono: ${monoLabel}`,
			families,
		}
	}
	if (sansLabel) {
		return {
			name: sansLabel,
			description: settings.useSystemSans
				? 'System normal (sans) font'
				: 'Local normal (sans) font',
			families,
		}
	}
	if (monoLabel) {
		return {
			name: monoLabel,
			description: 'Local monospace font',
			families,
		}
	}
	return {
		name: 'Local Fonts',
		description: 'Configure fonts in Local Fonts settings',
		families: {},
	}
}
