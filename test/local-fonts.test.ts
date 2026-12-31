import { describe, expect, it } from 'bun:test'
import {
	buildCombinedFontPack,
	buildMonoFamilies,
	buildSansFamilies,
	decodeBase64,
	displayFontName,
	fontExtensionOf,
	formatAxesSummary,
	isSupportedFontFile,
	parseFontAxes,
	uriToFilePath,
} from '../plugins/local-fonts/js/fonts'

function makeSfntWithFvar(
	sfntVersion: number,
	axes: Array<{ tag: string; min: number; def: number; max: number }>,
): Uint8Array {
	const hasFvar = axes.length > 0
	const numTables = hasFvar ? 2 : 1
	const fvarOffset = 12 + numTables * 16 + 16
	const fvarLength = hasFvar ? 16 + axes.length * 20 : 0
	const bytes = new Uint8Array(fvarOffset + fvarLength)
	const view = new DataView(bytes.buffer)

	view.setUint32(0, sfntVersion, false)
	view.setUint16(4, numTables, false)

	// Table 0: dummy 'head' record
	view.setUint32(12, 0x68656164, false)
	view.setUint32(20, 12 + numTables * 16, false)
	view.setUint32(24, 16, false)

	if (hasFvar) {
		// Table 1: 'fvar' record
		view.setUint32(28, 0x66766172, false)
		view.setUint32(36, fvarOffset, false)
		view.setUint32(40, fvarLength, false)

		view.setUint16(fvarOffset, 1, false) // majorVersion
		view.setUint16(fvarOffset + 2, 0, false) // minorVersion
		view.setUint16(fvarOffset + 4, 16, false) // axesArrayOffset
		view.setUint16(fvarOffset + 6, 2, false) // reserved
		view.setUint16(fvarOffset + 8, axes.length, false) // axisCount
		view.setUint16(fvarOffset + 10, 20, false) // axisSize

		axes.forEach((axis, index) => {
			const pos = fvarOffset + 16 + index * 20
			for (let j = 0; j < 4; j++) bytes[pos + j] = axis.tag.charCodeAt(j)
			view.setInt32(pos + 4, Math.round(axis.min * 65536), false)
			view.setInt32(pos + 8, Math.round(axis.def * 65536), false)
			view.setInt32(pos + 12, Math.round(axis.max * 65536), false)
		})
	}

	return bytes
}

describe('Local Fonts helpers', () => {
	it('accepts .ttf and .otf files case-insensitively and rejects other files', () => {
		expect(isSupportedFontFile('ComicCode-Regular.ttf')).toBe(true)
		expect(isSupportedFontFile('ComicCode-Bold.OTF')).toBe(true)
		expect(isSupportedFontFile('notes.txt')).toBe(false)
		expect(fontExtensionOf('ComicCode-Bold.OTF')).toBe('.otf')
		expect(fontExtensionOf('ComicCode-Regular.ttf')).toBe('.ttf')
		expect(displayFontName('ComicCodeLigatures-Regular.ttf')).toBe(
			'ComicCodeLigatures-Regular',
		)
	})

	it('decodes file:// URIs into absolute filesystem paths', () => {
		expect(
			uriToFilePath('file:///data/user/0/com.discord/files/Comic%20Code.otf'),
		).toBe('/data/user/0/com.discord/files/Comic Code.otf')
	})

	it('builds mono and sans families from a single Regular font file', () => {
		const mono = buildMonoFamilies({
			regular: { name: 'ComicCode.ttf', path: '/files/comic.ttf' },
		})

		expect(mono['ggmono-Normal']).toEqual([
			{ path: '/files/comic.ttf', weight: 400, italic: false },
		])
		expect(mono['ggmono-Bold']).toEqual([
			{ path: '/files/comic.ttf', weight: 700, italic: false },
		])
		expect(mono['SourceCodePro-Normal']).toEqual([
			{ path: '/files/comic.ttf', weight: 400, italic: false },
		])
		expect(mono['SourceCodePro-Bold']).toEqual([
			{ path: '/files/comic.ttf', weight: 700, italic: false },
		])

		const sans = buildSansFamilies({
			regular: { name: 'MySans.ttf', path: '/files/sans.ttf' },
		})
		expect(Object.keys(sans)).toEqual([
			'ggsans-Normal',
			'ggsans-Medium',
			'ggsans-Semibold',
			'ggsans-Bold',
			'ggsans-ExtraBold',
		])
	})

	it('maps optional Bold, Italic, and Bold Italic cuts to matching weights and slants', () => {
		const mono = buildMonoFamilies({
			regular: { name: 'R.otf', path: '/files/R.otf' },
			bold: { name: 'B.otf', path: '/files/B.otf' },
			italic: { name: 'I.otf', path: '/files/I.otf' },
			boldItalic: { name: 'BI.otf', path: '/files/BI.otf' },
		})

		expect(mono['ggmono-Normal']).toEqual([
			{ path: '/files/R.otf', weight: 400, italic: false },
			{ path: '/files/I.otf', weight: 400, italic: true },
		])
		expect(mono['ggmono-Bold']).toEqual([
			{ path: '/files/B.otf', weight: 700, italic: false },
			{ path: '/files/BI.otf', weight: 700, italic: true },
		])
	})

	it('returns empty family maps when Regular is unset', () => {
		expect(buildMonoFamilies({})).toEqual({})
		expect(
			buildSansFamilies({ bold: { name: 'B.ttf', path: '/files/B.ttf' } }),
		).toEqual({})
	})

	it('decodes standard and line-wrapped base64 without relying on atob', () => {
		const raw = new Uint8Array([0, 1, 127, 128, 254, 255, 77, 97, 110, 42])
		const encoded = Buffer.from(raw).toString('base64')
		const wrapped = `${encoded.slice(0, 6)}\r\n${encoded.slice(6)}\n`
		expect(decodeBase64(wrapped)).toEqual(raw)
		expect(decodeBase64('TQ==')).toEqual(new Uint8Array([77]))
		expect(decodeBase64('TWE=')).toEqual(new Uint8Array([77, 97]))
	})

	it('parses OpenType fvar variation axes from TTF and OTF headers and rejects static/invalid data', () => {
		const ttf = makeSfntWithFvar(0x00010000, [
			{ tag: 'wght', min: 100, def: 400, max: 900 },
			{ tag: 'slnt', min: -10, def: 0, max: 0 },
		])
		expect(parseFontAxes(ttf)).toEqual({
			wght: { min: 100, default: 400, max: 900 },
			slnt: { min: -10, default: 0, max: 0 },
		})

		const otf = makeSfntWithFvar(0x4f54544f, [
			{ tag: 'wght', min: 200, def: 400, max: 800 },
			{ tag: 'ital', min: 0, def: 0, max: 1 },
		])
		expect(parseFontAxes(otf)).toEqual({
			wght: { min: 200, default: 400, max: 800 },
			ital: { min: 0, default: 0, max: 1 },
		})

		// Round-trip through base64 just as FileModule.readFile(path, 'base64') returns
		const b64 = Buffer.from(ttf).toString('base64')
		expect(parseFontAxes(decodeBase64(b64))).toEqual({
			wght: { min: 100, default: 400, max: 900 },
			slnt: { min: -10, default: 0, max: 0 },
		})

		expect(parseFontAxes(makeSfntWithFvar(0x00010000, []))).toBeNull()
		expect(parseFontAxes(new Uint8Array([1, 2, 3]))).toBeNull()
	})

	it('formats detected variable axes for the settings UI', () => {
		expect(
			formatAxesSummary({
				wght: { min: 100, default: 400, max: 1000 },
				slnt: { min: -10, default: 0, max: 0 },
			}),
		).toBe('Variable (wght 100–1000, slnt -10–0)')
		expect(
			formatAxesSummary({
				wdth: { min: 75, default: 100, max: 125 },
			}),
		).toBe('Variable (wdth)')
		expect(formatAxesSummary(undefined)).toBeNull()
	})

	it('emits wght and synthesized slnt/ital axes for single variable font files', () => {
		const sans = buildSansFamilies({
			regular: {
				name: 'GoogleSansFlex.ttf',
				path: '/files/gsf.ttf',
				axes: {
					wght: { min: 1, default: 400, max: 1000 },
					slnt: { min: -10, default: 0, max: 0 },
				},
			},
		})

		expect(sans['ggsans-Normal']).toEqual([
			{
				path: '/files/gsf.ttf',
				weight: 400,
				italic: false,
				axes: { wght: 400 },
			},
			{
				path: '/files/gsf.ttf',
				weight: 400,
				italic: true,
				axes: { wght: 400, slnt: -10 },
			},
		])
		expect(sans['ggsans-ExtraBold']).toEqual([
			{
				path: '/files/gsf.ttf',
				weight: 800,
				italic: false,
				axes: { wght: 800 },
			},
			{
				path: '/files/gsf.ttf',
				weight: 800,
				italic: true,
				axes: { wght: 800, slnt: -10 },
			},
		])

		const clamped = buildMonoFamilies({
			regular: {
				name: 'NarrowRangeVF.ttf',
				path: '/files/narrow.ttf',
				axes: {
					wght: { min: 300, default: 400, max: 700 },
					ital: { min: 0, default: 0, max: 1 },
				},
			},
		})

		expect(clamped['ggmono-ExtraBold']).toEqual([
			{
				path: '/files/narrow.ttf',
				weight: 800,
				italic: false,
				axes: { wght: 700 },
			},
			{
				path: '/files/narrow.ttf',
				weight: 800,
				italic: true,
				axes: { wght: 700, ital: 1 },
			},
		])
	})

	it('handles wght-only variable fonts and split upright + italic variable fonts', () => {
		const uprightOnly = buildMonoFamilies({
			regular: {
				name: 'JetBrainsMono[wght].ttf',
				path: '/files/jb-reg.ttf',
				axes: { wght: { min: 100, default: 400, max: 800 } },
			},
		})
		expect(uprightOnly['ggmono-Bold']).toEqual([
			{
				path: '/files/jb-reg.ttf',
				weight: 700,
				italic: false,
				axes: { wght: 700 },
			},
		])

		const split = buildMonoFamilies({
			regular: {
				name: 'JetBrainsMono[wght].ttf',
				path: '/files/jb-reg.ttf',
				axes: { wght: { min: 100, default: 400, max: 800 } },
			},
			italic: {
				name: 'JetBrainsMono-Italic[wght].ttf',
				path: '/files/jb-ital.ttf',
				axes: { wght: { min: 100, default: 400, max: 800 } },
			},
		})
		expect(split['ggmono-Semibold']).toEqual([
			{
				path: '/files/jb-reg.ttf',
				weight: 600,
				italic: false,
				axes: { wght: 600 },
			},
			{
				path: '/files/jb-ital.ttf',
				weight: 600,
				italic: true,
				axes: { wght: 600 },
			},
		])
	})

	it('combines system sans font with a local monospace font in one pack', () => {
		const pack = buildCombinedFontPack({
			useSystemSans: true,
			sans: {},
			mono: {
				regular: {
					name: 'ComicCodeLigatures-Regular.ttf',
					path: '/files/comic.ttf',
				},
			},
		})

		expect(pack.name).toBe('System + ComicCodeLigatures-Regular')
		expect(pack.families['ggsans-Normal']).toBe('system-ui')
		expect(pack.families['ggsans-Medium']).toBe('system-ui')
		expect(pack.families['ggsans-Semibold']).toBe('system-ui')
		expect(pack.families['ggsans-Bold']).toBe('system-ui')
		expect(pack.families['ggsans-ExtraBold']).toBe('system-ui')
		expect(pack.families['ggmono-Normal']).toEqual([
			{ path: '/files/comic.ttf', weight: 400, italic: false },
		])
		expect(pack.families['SourceCodePro-Bold']).toEqual([
			{ path: '/files/comic.ttf', weight: 700, italic: false },
		])

		const monoOnly = buildCombinedFontPack({
			useSystemSans: false,
			sans: {},
			mono: {
				regular: { name: 'ComicCode.ttf', path: '/files/comic.ttf' },
			},
		})
		expect(monoOnly.name).toBe('ComicCode')
		expect(monoOnly.families['ggsans-Normal']).toBeUndefined()
		expect(monoOnly.families['ggmono-Normal']).toBeDefined()
	})
})
