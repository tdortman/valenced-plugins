import type { MemberLike, RoleColourStrings, RoleLike } from './types'

type Vec3 = [number, number, number]

const HexColourRe = /^#([0-9a-f]{6})$/i

export function normalizeHex(colour: unknown): string | null {
	if (typeof colour !== 'string') return null
	const trimmed = colour.trim()
	if (HexColourRe.test(trimmed)) return trimmed
	if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
		const [, r, g, b] = trimmed
		return `#${r}${r}${g}${g}${b}${b}`
	}
	return null
}

/** Positive 24-bit RGB integer (`0x00RRGGBB`), as Android's UserOrRoleMentionContentNode requires (`roleColor > 0`). */
export function hexToRgbInt(colour: unknown): number | null {
	const hex = normalizeHex(colour)
	if (!hex) return null
	return Number.parseInt(hex.slice(1), 16)
}

/** Signed 32-bit opaque ARGB integer (`0xFFRRGGBB`), as Discord's native chat textColor uses. */
export function hexToArgb(colour: unknown): number | null {
	const rgb = hexToRgbInt(colour)
	return rgb === null ? null : 0xff000000 | rgb | 0
}

export function extractColourHexes(
	colourStrings?: RoleColourStrings | null,
	colourString?: string | null,
): string[] {
	const raw = [
		colourStrings?.primaryColor,
		colourStrings?.secondaryColor,
		colourStrings?.tertiaryColor,
	]
	const out: string[] = []
	for (const candidate of raw) {
		const hex = normalizeHex(candidate)
		if (hex && !out.includes(hex)) out.push(hex)
	}
	if (out.length === 0) {
		const fallback = normalizeHex(colourString)
		if (fallback) out.push(fallback)
	}
	return out
}

export function primaryColourHex(
	source?: MemberLike | RoleLike | null,
): string | null {
	if (!source) return null
	return extractColourHexes(source.colorStrings, source.colorString)[0] ?? null
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

const toLinear = (channel: number) => {
	const c = channel / 255
	return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

const toSrgb = (c: number) => {
	const clamped = clamp01(c)
	const encoded =
		clamped <= 0.0031308
			? 12.92 * clamped
			: 1.055 * clamped ** (1 / 2.4) - 0.055
	return Math.round(255 * clamp01(encoded))
}

function argbToOklab(argb: number): Vec3 {
	const lr = toLinear((argb >>> 16) & 0xff)
	const lg = toLinear((argb >>> 8) & 0xff)
	const lb = toLinear(argb & 0xff)

	const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
	const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
	const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)

	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
	]
}

function oklabToArgb([L, a, b]: Vec3, alphaSource: number): number {
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3

	const r = toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
	const g = toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
	const bl = toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)

	return (alphaSource & 0xff000000) | (r << 16) | (g << 8) | bl | 0
}

/** Mixes `saturation`% of `roleArgb` into `baseArgb` in Oklab, matching CSS `color-mix(in oklab, ...)`. */
export function blendArgb(
	baseArgb: number,
	roleArgb: number,
	saturation: number,
): number {
	const ratio = clamp01(saturation / 100)
	if (ratio <= 0) return baseArgb
	if (ratio >= 1) return (baseArgb & 0xff000000) | (roleArgb & 0xffffff) | 0

	const base = argbToOklab(baseArgb)
	const role = argbToOklab(roleArgb)

	return oklabToArgb(
		[
			base[0] + (role[0] - base[0]) * ratio,
			base[1] + (role[1] - base[1]) * ratio,
			base[2] + (role[2] - base[2]) * ratio,
		],
		baseArgb,
	)
}
