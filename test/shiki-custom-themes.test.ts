import { describe, expect, it } from 'bun:test'
import {
	buildNativeViewerPayload,
	coalesceStyledRuns,
	extractJsonPalette,
	labelFromSourceName,
	mergeIncludedTheme,
	normaliseShikiTheme,
	normaliseThemeUrl,
	parseHexToArgb,
	parseThemeJson,
	patchShikiIndexJson,
	stripJsonCommentsAndTrailingCommas,
	tokenizeJson,
} from '../plugins/shiki-custom-themes/js/theme'

describe('Shiki Custom Themes parsing and normalisation', () => {
	it('strips JSONC comments and trailing commas without altering string literals', () => {
		const raw = `{
			// Leading line comment
			"name": "My // Theme /* intact */",
			/* Block comment */
			"colors": {
				"editor.background": "#1e1e2e",
				"editor.foreground": "#cdd6f4", // trailing comma next
			},
			"tokenColors": [
				{ "scope": "string", "settings": { "foreground": "#a6e3a1", }, },
			],
		}`
		const parsed = parseThemeJson(raw)
		expect(parsed.name).toBe('My // Theme /* intact */')
		expect((parsed.colors as Record<string, string>)['editor.background']).toBe(
			'#1e1e2e',
		)
		expect(stripJsonCommentsAndTrailingCommas('{"u":"https://a/b",}')).toBe(
			'{"u":"https://a/b"}',
		)
	})

	it('normalises raw URLs and rewrites GitHub blob links to raw.githubusercontent.com', () => {
		expect(
			normaliseThemeUrl(
				'  https://github.com/catppuccin/vscode/blob/main/themes/mocha.json ',
			),
		).toBe(
			'https://raw.githubusercontent.com/catppuccin/vscode/main/themes/mocha.json',
		)
		expect(normaliseThemeUrl('https://example.com/themes/custom.json')).toBe(
			'https://example.com/themes/custom.json',
		)
		expect(() => normaliseThemeUrl('ftp://example.com/theme.json')).toThrow()
		expect(() => normaliseThemeUrl('   ')).toThrow()
		expect(
			labelFromSourceName(
				'https://raw.githubusercontent.com/org/repo/main/My%20Theme.jsonc?raw=1',
			),
		).toBe('My Theme')
	})

	it('normalises VS Code themes and merges included base themes', () => {
		const base = {
			colors: {
				'editor.background': '#101010',
				'editor.foreground': '#eeeeee',
			},
			tokenColors: [{ scope: 'string', settings: { foreground: '#00ff00' } }],
		}
		const child = {
			include: './base.json',
			name: 'Child Theme',
			colors: { 'editor.background': '#11111b' },
			tokenColors: [
				{
					scope: 'support.type.property-name.json',
					settings: { foreground: '#89b4fa' },
				},
			],
		}

		const merged = mergeIncludedTheme(base, child)
		expect(merged.include).toBeUndefined()
		expect((merged.colors as Record<string, string>)['editor.background']).toBe(
			'#11111b',
		)
		expect((merged.colors as Record<string, string>)['editor.foreground']).toBe(
			'#eeeeee',
		)
		expect((merged.tokenColors as unknown[]).length).toBe(2)

		const { theme, label } = normaliseShikiTheme(merged, 'dark')
		expect(label).toBe('Child Theme')
		expect(theme.name).toBe('custom-dark')
		expect(theme.type).toBe('dark')
		expect(theme.colors['editor.background']).toBe('#11111b')

		expect(() => normaliseShikiTheme({ name: 'Empty' }, 'dark')).toThrow()
	})

	it('injects configured custom themes into Shiki index.json without removing built-ins', () => {
		const original = JSON.stringify({
			languages: { json: 'json' },
			themes: {
				'github-dark-default': { label: 'GitHub Dark', type: 'dark' },
				'github-light-default': { label: 'GitHub Light', type: 'light' },
			},
		})

		expect(patchShikiIndexJson(original, {})).toBe(original)

		const patched = JSON.parse(
			patchShikiIndexJson(original, {
				dark: { label: 'Rose Pine Moon' },
				light: { label: 'Flexoki Light' },
			}),
		)
		expect(Object.keys(patched.themes)).toEqual([
			'custom-dark',
			'custom-light',
			'github-dark-default',
			'github-light-default',
		])
		expect(patched.themes['custom-dark']).toEqual({
			label: 'Custom: Rose Pine Moon',
			type: 'dark',
		})
		expect(patched.themes['custom-light']).toEqual({
			label: 'Custom: Flexoki Light',
			type: 'light',
		})
	})
})

describe('View Raw JSON syntax highlighting', () => {
	const catppuccinLike = {
		name: 'catppuccin-mocha',
		type: 'dark',
		colors: {
			'editor.background': '#1e1e2e',
			'editor.foreground': '#cdd6f4',
		},
		tokenColors: [
			{ scope: 'string', settings: { foreground: '#a6e3a1' } },
			{
				scope: 'support.type.property-name.json',
				settings: { foreground: '#89b4fa' },
			},
			{
				scope: 'constant.character.escape',
				settings: { foreground: '#f5c2e7', fontStyle: 'bold' },
			},
			{ scope: 'constant.numeric', settings: { foreground: '#fab387' } },
			{
				scope: 'constant.language',
				settings: { foreground: '#cba6f7', fontStyle: 'italic' },
			},
			{ scope: 'punctuation', settings: { foreground: '#9399b2' } },
		],
	}

	it('resolves TextMate tokenColors scopes into a JSON palette', () => {
		const palette = extractJsonPalette(catppuccinLike, 'dark')
		expect(palette.bg).toBe('#1e1e2e')
		expect(palette.fg).toBe('#cdd6f4')
		expect(palette.styles.key.color).toBe('#89b4fa')
		expect(palette.styles.string.color).toBe('#a6e3a1')
		expect(palette.styles.escape).toEqual({ color: '#f5c2e7', bold: true })
		expect(palette.styles.number.color).toBe('#fab387')
		expect(palette.styles.boolean).toEqual({ color: '#cba6f7', italic: true })
		expect(palette.styles.punct.color).toBe('#9399b2')
	})

	it('tokenizes JSON keys, strings, escapes, numbers, booleans, null, and coalesces adjacent runs', () => {
		const json = JSON.stringify(
			{
				id: '123',
				text: 'hello\n"world"',
				count: -42.5,
				bot: false,
				ref: null,
			},
			null,
			2,
		)

		const tokens = tokenizeJson(json)
		// Round-tripping every token text must reconstruct the exact JSON string.
		expect(tokens.map(t => t.text).join('')).toBe(json)

		expect(tokens.find(t => t.text === '"id"')?.kind).toBe('key')
		expect(tokens.find(t => t.text === '"123"')?.kind).toBe('string')
		expect(tokens.find(t => t.text === '\\n')?.kind).toBe('escape')
		expect(tokens.find(t => t.text === '\\"')?.kind).toBe('escape')
		expect(tokens.find(t => t.text === '-42.5')?.kind).toBe('number')
		expect(tokens.find(t => t.text === 'false')?.kind).toBe('boolean')
		expect(tokens.find(t => t.text === 'null')?.kind).toBe('boolean')

		const palette = extractJsonPalette(catppuccinLike, 'dark')
		const runs = coalesceStyledRuns(tokens, palette)
		expect(runs.map(r => r.text).join('')).toBe(json)
		expect(runs.length).toBeLessThanOrEqual(tokens.length)
	})

	it('respects ancestor scope stacks and ignores legacy Atom > combinators like OneDarkPro', () => {
		const oneDarkProRules = {
			type: 'dark',
			colors: {
				'editor.background': '#090909',
				'editor.foreground': '#abb2bf',
			},
			tokenColors: [
				{ scope: 'string', settings: { foreground: '#89CA78' } },
				{ scope: 'constant.numeric', settings: { foreground: '#D19A66' } },
				{ scope: 'constant', settings: { foreground: '#D19A66' } },
				{
					scope: 'constant.character.escape',
					settings: { foreground: '#2BBAC5' },
				},
				{
					scope:
						'source.json meta.structure.dictionary.json > constant.language.json',
					settings: { foreground: '#2BBAC5' },
				},
				{
					scope: 'support.type.property-name.json',
					settings: { foreground: '#EF596F' },
				},
				{
					scope: 'support.type.property-name.json punctuation',
					settings: { foreground: '#EF596F' },
				},
			],
		}

		const palette = extractJsonPalette(oneDarkProRules, 'dark')
		expect(palette.bg).toBe('#090909')
		expect(palette.fg).toBe('#abb2bf')
		expect(palette.styles.key.color).toBe('#EF596F')
		expect(palette.styles.string.color).toBe('#89CA78')
		expect(palette.styles.number.color).toBe('#D19A66')
		expect(palette.styles.boolean.color).toBe('#D19A66')
		expect(palette.styles.punct.color).toBe('#abb2bf')
	})

	it('parses hex colours into signed Android ARGB ints and encodes native viewer spans', () => {
		expect(parseHexToArgb('#090909', 0)).toBe(0xff090909 | 0)
		expect(parseHexToArgb('#abc', 0)).toBe(0xffaabbcc | 0)
		expect(parseHexToArgb('#11223380', 0)).toBe(0x80112233 | 0)
		expect(parseHexToArgb('invalid', 0xff123456)).toBe(0xff123456 | 0)

		const json = '{"ok": true}'
		const palette = extractJsonPalette(catppuccinLike, 'dark')
		const runs = coalesceStyledRuns(tokenizeJson(json), palette)
		const decoded = JSON.parse(
			buildNativeViewerPayload('Message JSON', json, palette, runs),
		) as {
			title: string
			content: string
			fg: number
			bg: number
			spans: number[]
		}

		expect(decoded.title).toBe('Message JSON')
		expect(decoded.content).toBe(json)
		expect(decoded.bg).toBe(0xff1e1e2e | 0)
		expect(decoded.fg).toBe(0xffcdd6f4 | 0)
		expect(decoded.spans.length % 4).toBe(0)

		const spanMap = new Map<string, { color: number; style: number }>()
		for (let i = 0; i < decoded.spans.length; i += 4) {
			const [start, end, color, style] = decoded.spans.slice(i, i + 4)
			spanMap.set(json.slice(start, end), { color, style })
		}
		expect(spanMap.get('"ok"')).toEqual({ color: 0xff89b4fa | 0, style: 0 })
		expect(spanMap.get('true')).toEqual({ color: 0xffcba6f7 | 0, style: 2 })

		const plain = JSON.parse(
			buildNativeViewerPayload('Message JSON', json, palette, null),
		) as { spans: number[] }
		expect(plain.spans).toEqual([])
	})
})
