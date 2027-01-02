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
	/** Path to a copy with adjusted `head.unitsPerEm` so its x-height matches Discord's default font. */
	normalizedPath?: string
	/** Effective size multiplier applied in `normalizedPath` (e.g. `0.86`), or `1` when already matched. */
	normalizedScale?: number
}

export interface FontMetrics {
	unitsPerEm: number
	xHeight?: number
	capHeight?: number
}

export type RoleFontSet = Partial<Record<FontCut, FontFileEntry>>

export interface LocalFontsSettings {
	sans: RoleFontSet
	mono: RoleFontSet
	useSystemSans?: boolean
	matchDiscordSize?: boolean
}

export const DefaultSettings: LocalFontsSettings = {
	sans: {},
	mono: {},
	useSystemSans: false,
	matchDiscordSize: true,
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
const HeadTag = 0x68656164 // 'head'
const Os2Tag = 0x4f532f32 // 'OS/2'
const HeadMagicNumber = 0x5f0f3cf5
const SfntChecksumMagic = 0xb1b0afba
const MinUnitsPerEm = 16
const MaxUnitsPerEm = 16384
const MinNormalizedScale = 0.5
const MaxNormalizedScale = 1.5
const SizeMatchDeadband = 0.02

/** Target relative metrics of Discord's stock fonts (gg sans and Source Code Pro). */
const DiscordTargetMetrics: Record<
	FontRoleKey,
	{ xHeight: number; capHeight: number }
> = {
	sans: { xHeight: 0.47, capHeight: 0.69 },
	mono: { xHeight: 0.486, capHeight: 0.66 },
}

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

/** Pure-JS base64 encoder that does not depend on global `btoa` or `Buffer` (Hermes-safe). */
export function encodeBase64(bytes: Uint8Array): string {
	const chunks: string[] = []
	const batchBytes = 12288 // multiple of 3 for chunked string assembly
	for (let start = 0; start < bytes.length; start += batchBytes) {
		const end = Math.min(start + batchBytes, bytes.length)
		let part = ''
		for (let i = start; i < end; i += 3) {
			const b0 = bytes[i]
			const has1 = i + 1 < bytes.length
			const has2 = i + 2 < bytes.length
			const b1 = has1 ? bytes[i + 1] : 0
			const b2 = has2 ? bytes[i + 2] : 0
			const n = (b0 << 16) | (b1 << 8) | b2
			part +=
				Base64Alphabet[(n >>> 18) & 63] +
				Base64Alphabet[(n >>> 12) & 63] +
				(has1 ? Base64Alphabet[(n >>> 6) & 63] : '=') +
				(has2 ? Base64Alphabet[n & 63] : '=')
		}
		chunks.push(part)
	}
	return chunks.join('')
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

interface SfntTableRecord {
	recordOffset: number
	offset: number
	length: number
}

function findSfntTable(
	bytes: Uint8Array,
	view: DataView,
	tag: number,
): SfntTableRecord | null {
	if (bytes.byteLength < 12) return null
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

	for (let i = 0; i < numTables; i++) {
		const recordOffset = 12 + i * 16
		if (view.getUint32(recordOffset, false) === tag) {
			const offset = view.getUint32(recordOffset + 8, false)
			const length = view.getUint32(recordOffset + 12, false)
			if (offset + length > bytes.byteLength) return null
			return { recordOffset, offset, length }
		}
	}
	return null
}

function computeSfntChecksum(
	bytes: Uint8Array,
	offset: number,
	length: number,
): number {
	const end = offset + length
	let sum = 0
	for (let pos = offset; pos < end; pos += 4) {
		const b0 = bytes[pos] ?? 0
		const b1 = pos + 1 < end ? bytes[pos + 1] : 0
		const b2 = pos + 2 < end ? bytes[pos + 2] : 0
		const b3 = pos + 3 < end ? bytes[pos + 3] : 0
		const word = ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0
		sum = (sum + word) >>> 0
	}
	return sum
}

/**
 * Parses OpenType `fvar` variation axes from a `.ttf` / `.otf` binary buffer.
 * Returns `null` for static fonts or unrecognized headers.
 */
export function parseFontAxes(bytes: Uint8Array): FontAxes | null {
	if (bytes.byteLength < 12) return null
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	const fvar = findSfntTable(bytes, view, FvarTag)
	if (!fvar || fvar.length < 16) return null
	if (view.getUint16(fvar.offset, false) !== 1) return null

	const axesArrayOffset = view.getUint16(fvar.offset + 4, false)
	const axisCount = view.getUint16(fvar.offset + 8, false)
	const axisSize = view.getUint16(fvar.offset + 10, false)
	if (axesArrayOffset < 16 || axisCount === 0 || axisSize < 20) return null

	const axesStart = fvar.offset + axesArrayOffset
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

/**
 * Reads `head.unitsPerEm` and `OS/2` v2+ `sxHeight` / `sCapHeight` from a `.ttf` / `.otf` buffer.
 */
export function parseFontMetrics(bytes: Uint8Array): FontMetrics | null {
	if (bytes.byteLength < 12) return null
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

	const head = findSfntTable(bytes, view, HeadTag)
	if (!head || head.length < 54) return null
	if (view.getUint32(head.offset + 12, false) !== HeadMagicNumber) return null

	const unitsPerEm = view.getUint16(head.offset + 18, false)
	if (unitsPerEm < MinUnitsPerEm || unitsPerEm > MaxUnitsPerEm) return null

	const metrics: FontMetrics = { unitsPerEm }
	const os2 = findSfntTable(bytes, view, Os2Tag)
	if (os2 && os2.length >= 90) {
		const version = view.getUint16(os2.offset, false)
		if (version >= 2) {
			const xHeight = view.getInt16(os2.offset + 86, false)
			const capHeight = view.getInt16(os2.offset + 88, false)
			if (xHeight > 0) metrics.xHeight = xHeight
			if (capHeight > 0) metrics.capHeight = capHeight
		}
	}

	return metrics
}

/**
 * Computes the `head.unitsPerEm` needed to match Discord's default font height for `role`.
 * Returns `null` when metrics are unavailable or the font is already within 2% of Discord's size.
 */
export function computeNormalizedUnitsPerEm(
	metrics: FontMetrics,
	role: FontRoleKey,
): { unitsPerEm: number; scale: number } | null {
	const target = DiscordTargetMetrics[role]
	let rawScale: number | null = null

	if (metrics.xHeight && metrics.xHeight > 0) {
		rawScale = target.xHeight / (metrics.xHeight / metrics.unitsPerEm)
	} else if (metrics.capHeight && metrics.capHeight > 0) {
		rawScale = target.capHeight / (metrics.capHeight / metrics.unitsPerEm)
	}
	if (rawScale === null || !Number.isFinite(rawScale) || rawScale <= 0) {
		return null
	}

	const clampedScale = Math.min(
		MaxNormalizedScale,
		Math.max(MinNormalizedScale, rawScale),
	)
	if (Math.abs(clampedScale - 1) < SizeMatchDeadband) return null

	const nextUpem = Math.min(
		MaxUnitsPerEm,
		Math.max(MinUnitsPerEm, Math.round(metrics.unitsPerEm / clampedScale)),
	)
	if (nextUpem === metrics.unitsPerEm) return null

	return {
		unitsPerEm: nextUpem,
		scale: metrics.unitsPerEm / nextUpem,
	}
}

/**
 * Returns a copy of an OpenType font buffer with `head.unitsPerEm` rewritten and checksums updated.
 */
export function patchFontUnitsPerEm(
	bytes: Uint8Array,
	newUnitsPerEm: number,
): Uint8Array | null {
	if (
		!Number.isInteger(newUnitsPerEm) ||
		newUnitsPerEm < MinUnitsPerEm ||
		newUnitsPerEm > MaxUnitsPerEm
	) {
		return null
	}
	if (bytes.byteLength < 12) return null

	const inView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	const head = findSfntTable(bytes, inView, HeadTag)
	if (!head || head.length < 54) return null
	if (inView.getUint32(head.offset + 12, false) !== HeadMagicNumber) return null

	const out = bytes.slice()
	const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
	view.setUint16(head.offset + 18, newUnitsPerEm, false)
	view.setUint32(head.offset + 8, 0, false)

	const headChecksum = computeSfntChecksum(out, head.offset, head.length)
	view.setUint32(head.recordOffset + 4, headChecksum, false)

	const totalChecksum = computeSfntChecksum(out, 0, out.byteLength)
	view.setUint32(
		head.offset + 8,
		(SfntChecksumMagic - totalChecksum) >>> 0,
		false,
	)

	return out
}

/**
 * Scales a font's `head.unitsPerEm` to match Discord's default font height for `role`.
 * Returns `null` if no scaling is needed or metrics are missing.
 */
export function normalizeFontSize(
	bytes: Uint8Array,
	role: FontRoleKey,
): { bytes: Uint8Array; scale: number } | null {
	const metrics = parseFontMetrics(bytes)
	if (!metrics) return null
	const target = computeNormalizedUnitsPerEm(metrics, role)
	if (!target) return null
	const patched = patchFontUnitsPerEm(bytes, target.unitsPerEm)
	if (!patched) return null
	return { bytes: patched, scale: target.scale }
}

export function formatScaleSummary(scale?: number): string | null {
	if (scale == null || !Number.isFinite(scale) || Math.abs(scale - 1) < 0.01) {
		return null
	}
	return `${Math.round(scale * 100)}% size`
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

function effectiveFontPath(
	entry: FontFileEntry,
	matchDiscordSize: boolean,
): string {
	return matchDiscordSize ? (entry.normalizedPath ?? entry.path) : entry.path
}

function buildRoleFamilies(
	set: RoleFontSet,
	familyWeights: ReadonlyArray<readonly [name: string, weight: number]>,
	matchDiscordSize = true,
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
				path: effectiveFontPath(uprightEntry, matchDiscordSize),
				weight,
				italic: false,
				...(uprightAxes ? { axes: uprightAxes } : {}),
			},
		]

		const explicitItalic = isHeavy ? boldItalic : italic
		if (explicitItalic?.path) {
			const italicAxes = variantAxesFor(explicitItalic, weight, false)
			variants.push({
				path: effectiveFontPath(explicitItalic, matchDiscordSize),
				weight,
				italic: true,
				...(italicAxes ? { axes: italicAxes } : {}),
			})
		} else if (canSynthesizeItalic(uprightEntry)) {
			const synthAxes = variantAxesFor(uprightEntry, weight, true)
			variants.push({
				path: effectiveFontPath(uprightEntry, matchDiscordSize),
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
	matchDiscordSize = true,
): FontPackDefinition['families'] {
	if (useSystem) {
		const families: FontPackDefinition['families'] = {}
		for (const [family] of SansFamilies) families[family] = 'system-ui'
		return families
	}
	return buildRoleFamilies(set, SansFamilies, matchDiscordSize)
}

export function buildMonoFamilies(
	set: RoleFontSet,
	matchDiscordSize = true,
): Record<string, FontVariant[]> {
	return buildRoleFamilies(set, MonoFamilies, matchDiscordSize)
}

export function buildCombinedFontPack(
	settings: LocalFontsSettings,
): FontPackDefinition {
	const matchSize = settings.matchDiscordSize ?? true
	const sans = buildSansFamilies(
		settings.sans,
		Boolean(settings.useSystemSans),
		matchSize,
	)
	const mono = buildMonoFamilies(settings.mono, matchSize)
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
