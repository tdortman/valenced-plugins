export type ThemePolarity = 'dark' | 'light'

export interface CustomThemeSlot {
	label: string
	url?: string
	sourceName?: string
	previousTheme?: string
}

export interface ShikiCustomThemesSettings {
	dark?: CustomThemeSlot
	light?: CustomThemeSlot
	highlightViewRaw: boolean
}

export const DefaultSettings: ShikiCustomThemesSettings = {
	highlightViewRaw: true,
}

export function customThemeIdFor(polarity: ThemePolarity): string {
	return polarity === 'light' ? 'custom-light' : 'custom-dark'
}

export interface NormalisedShikiTheme {
	name: string
	displayName: string
	type: ThemePolarity
	fg?: string
	bg?: string
	colors: Record<string, string>
	tokenColors?: unknown[]
	settings?: unknown[]
	[key: string]: unknown
}

export type JsonTokenKind = keyof typeof ScopeStacks | 'plain'

export interface JsonStyle {
	color?: string
	bold?: boolean
	italic?: boolean
	underline?: boolean
}

export interface JsonThemePalette {
	fg: string
	bg: string
	styles: Record<JsonTokenKind, JsonStyle>
}

export interface JsonToken {
	text: string
	kind: JsonTokenKind
}

export interface StyledRun {
	text: string
	style: JsonStyle
}

const DefaultDarkFg = '#e6edf3'
const DefaultDarkBg = '#1e1f22'
const DefaultLightFg = '#24292f'
const DefaultLightBg = '#f2f3f5'

/**
 * Strips JSONC comments (`//` and `/* ... *\/`) and trailing commas outside string literals
 * so standard VS Code theme files parse cleanly with `JSON.parse`.
 */
export function stripJsonCommentsAndTrailingCommas(input: string): string {
	let withoutComments = ''
	let i = 0
	let inString = false

	while (i < input.length) {
		const ch = input[i]
		const next = input[i + 1]

		if (inString) {
			withoutComments += ch
			if (ch === '\\' && next !== undefined) {
				withoutComments += next
				i += 2
				continue
			}
			if (ch === '"') inString = false
			i++
			continue
		}

		if (ch === '"') {
			inString = true
			withoutComments += ch
			i++
			continue
		}

		if (ch === '/' && next === '/') {
			i += 2
			while (i < input.length && input[i] !== '\n' && input[i] !== '\r') i++
			continue
		}

		if (ch === '/' && next === '*') {
			i += 2
			while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
				i++
			}
			i += 2
			continue
		}

		withoutComments += ch
		i++
	}

	// Remove trailing commas before `}` or `]` outside strings.
	let out = ''
	inString = false
	for (let j = 0; j < withoutComments.length; j++) {
		const ch = withoutComments[j]
		if (inString) {
			out += ch
			if (ch === '\\' && withoutComments[j + 1] !== undefined) {
				out += withoutComments[++j]
			} else if (ch === '"') {
				inString = false
			}
			continue
		}
		if (ch === '"') {
			inString = true
			out += ch
			continue
		}
		if (ch === ',') {
			let k = j + 1
			while (k < withoutComments.length && /\s/.test(withoutComments[k])) k++
			if (withoutComments[k] === '}' || withoutComments[k] === ']') continue
		}
		out += ch
	}

	return out
}

export function parseThemeJson(text: string): Record<string, unknown> {
	const cleaned = stripJsonCommentsAndTrailingCommas(
		text.replace(/^\uFEFF/, ''),
	)
	const parsed: unknown = JSON.parse(cleaned)
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error('Theme file must be a JSON object.')
	}
	return parsed as Record<string, unknown>
}

/**
 * Validates a custom theme URL and rewrites GitHub `blob` URLs to `raw.githubusercontent.com`.
 */
export function normaliseThemeUrl(rawUrl: string): string {
	const trimmed = rawUrl.trim()
	if (!trimmed) throw new Error('Enter a theme URL.')

	const match = /^https?:\/\/[^\s]+$/i.exec(trimmed)
	if (!match) throw new Error('URL must start with http:// or https://.')

	const githubBlob =
		/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i.exec(trimmed)
	if (githubBlob) {
		return `https://raw.githubusercontent.com/${githubBlob[1]}/${githubBlob[2]}/${githubBlob[3]}`
	}

	return trimmed
}

export function labelFromSourceName(source: string): string {
	const tail = source.split('/').pop() ?? source
	const clean = decodeURIComponent(tail.split('?')[0] ?? tail).replace(
		/\.jsonc?$/i,
		'',
	)
	return clean.trim() || 'Custom'
}

export function mergeIncludedTheme(
	base: Record<string, unknown>,
	child: Record<string, unknown>,
): Record<string, unknown> {
	const baseColors =
		typeof base.colors === 'object' &&
		base.colors !== null &&
		!Array.isArray(base.colors)
			? (base.colors as Record<string, unknown>)
			: {}
	const childColors =
		typeof child.colors === 'object' &&
		child.colors !== null &&
		!Array.isArray(child.colors)
			? (child.colors as Record<string, unknown>)
			: {}
	const baseTokens = Array.isArray(base.tokenColors)
		? base.tokenColors
		: Array.isArray(base.settings)
			? base.settings
			: []
	const childTokens = Array.isArray(child.tokenColors)
		? child.tokenColors
		: Array.isArray(child.settings)
			? child.settings
			: []

	const merged: Record<string, unknown> = {
		...base,
		...child,
		colors: { ...baseColors, ...childColors },
		tokenColors: [...baseTokens, ...childTokens],
	}
	const { include: _, ...withoutInclude } = merged
	return withoutInclude
}

export function normaliseShikiTheme(
	raw: Record<string, unknown>,
	polarity: ThemePolarity,
	fallbackLabel?: string,
): { theme: NormalisedShikiTheme; label: string } {
	const hasTokens =
		Array.isArray(raw.tokenColors) || Array.isArray(raw.settings)
	const rawColors =
		typeof raw.colors === 'object' &&
		raw.colors !== null &&
		!Array.isArray(raw.colors)
			? (raw.colors as Record<string, unknown>)
			: null
	if (!hasTokens && !rawColors) {
		throw new Error(
			'Theme JSON must define `tokenColors`, `settings`, or `colors`.',
		)
	}

	const rawLabel =
		(typeof raw.displayName === 'string' && raw.displayName.trim()) ||
		(typeof raw.name === 'string' && raw.name.trim()) ||
		fallbackLabel?.trim() ||
		(polarity === 'light' ? 'Custom Light' : 'Custom Dark')

	const colors: Record<string, string> = {}
	if (rawColors) {
		for (const [k, v] of Object.entries(rawColors)) {
			if (typeof v === 'string') colors[k] = v
		}
	}

	const globalStyle = findGlobalRuleStyle(raw)
	const defaultFg = polarity === 'light' ? DefaultLightFg : DefaultDarkFg
	const defaultBg = polarity === 'light' ? DefaultLightBg : DefaultDarkBg

	const fg =
		validHex(typeof raw.fg === 'string' ? raw.fg : undefined) ??
		validHex(colors['editor.foreground']) ??
		validHex(globalStyle.foreground) ??
		defaultFg
	const bg =
		validHex(typeof raw.bg === 'string' ? raw.bg : undefined) ??
		validHex(colors['editor.background']) ??
		validHex(globalStyle.background) ??
		defaultBg

	if (!colors['editor.foreground']) colors['editor.foreground'] = fg
	if (!colors['editor.background']) colors['editor.background'] = bg

	const id = customThemeIdFor(polarity)
	const theme: NormalisedShikiTheme = {
		...raw,
		name: id,
		displayName: rawLabel,
		type: polarity,
		colors,
	}

	return { theme, label: rawLabel }
}

/**
 * Injects configured custom themes into `palmdevs.shiki-codeblocks`'s `index.json`.
 */
export function patchShikiIndexJson(
	rawIndexJson: string,
	settings: Partial<ShikiCustomThemesSettings>,
): string {
	const index = JSON.parse(rawIndexJson) as {
		languages?: Record<string, string>
		themes?: Record<string, { label: string; type: ThemePolarity }>
	}

	const injected: Record<string, { label: string; type: ThemePolarity }> = {}
	if (settings.dark?.label) {
		injected[customThemeIdFor('dark')] = {
			label: `Custom: ${settings.dark.label}`,
			type: 'dark',
		}
	}
	if (settings.light?.label) {
		injected[customThemeIdFor('light')] = {
			label: `Custom: ${settings.light.label}`,
			type: 'light',
		}
	}

	if (!Object.keys(injected).length) return rawIndexJson

	return JSON.stringify({
		...index,
		themes: {
			...injected,
			...index.themes,
		},
	})
}

interface RawTokenRule {
	scope?: string | string[]
	settings?: {
		foreground?: string
		background?: string
		fontStyle?: string
	}
}

const ScopeStacks = {
	key: [
		'source.json',
		'meta.structure.dictionary.json',
		'string.json',
		'support.type.property-name.json',
	],
	string: [
		'source.json',
		'meta.structure.dictionary.json',
		'meta.structure.dictionary.value.json',
		'string.quoted.double.json',
	],
	escape: [
		'source.json',
		'meta.structure.dictionary.json',
		'meta.structure.dictionary.value.json',
		'string.quoted.double.json',
		'constant.character.escape.json',
	],
	number: [
		'source.json',
		'meta.structure.dictionary.json',
		'meta.structure.dictionary.value.json',
		'constant.numeric.json',
	],
	boolean: [
		'source.json',
		'meta.structure.dictionary.json',
		'meta.structure.dictionary.value.json',
		'constant.language.json',
	],
	punct: [
		'source.json',
		'meta.structure.dictionary.json',
		'punctuation.definition.dictionary.begin.json',
	],
} as const

/**
 * Extracts a JSON syntax-highlighting palette from a VS Code / Shiki theme JSON object.
 */
export function extractJsonPalette(
	theme: Record<string, unknown> | null,
	polarity: ThemePolarity,
): JsonThemePalette {
	const defaultFg = polarity === 'light' ? DefaultLightFg : DefaultDarkFg
	const defaultBg = polarity === 'light' ? DefaultLightBg : DefaultDarkBg

	if (!theme) {
		return {
			fg: defaultFg,
			bg: defaultBg,
			styles: {
				plain: { color: defaultFg },
				key: { color: polarity === 'light' ? '#0550ae' : '#79c0ff' },
				string: { color: polarity === 'light' ? '#0a3069' : '#a5d6ff' },
				escape: { color: polarity === 'light' ? '#cf222e' : '#ff7b72' },
				number: { color: polarity === 'light' ? '#0550ae' : '#79c0ff' },
				boolean: { color: polarity === 'light' ? '#cf222e' : '#ff7b72' },
				punct: { color: defaultFg },
			},
		}
	}

	const colors =
		typeof theme.colors === 'object' &&
		theme.colors !== null &&
		!Array.isArray(theme.colors)
			? (theme.colors as Record<string, unknown>)
			: {}
	const globalStyle = findGlobalRuleStyle(theme)
	const fg =
		validHex(typeof theme.fg === 'string' ? theme.fg : undefined) ??
		validHex(
			typeof colors['editor.foreground'] === 'string'
				? colors['editor.foreground']
				: undefined,
		) ??
		validHex(globalStyle.foreground) ??
		defaultFg
	const bg =
		validHex(typeof theme.bg === 'string' ? theme.bg : undefined) ??
		validHex(
			typeof colors['editor.background'] === 'string'
				? colors['editor.background']
				: undefined,
		) ??
		validHex(globalStyle.background) ??
		defaultBg

	const rules = collectTokenRules(theme)
	const resolve = (kind: Exclude<JsonTokenKind, 'plain'>): JsonStyle => {
		const matched = matchScopeStack(rules, ScopeStacks[kind])
		return {
			color: matched.color ?? fg,
			...(matched.bold ? { bold: true } : {}),
			...(matched.italic ? { italic: true } : {}),
			...(matched.underline ? { underline: true } : {}),
		}
	}

	return {
		fg,
		bg,
		styles: {
			plain: { color: fg },
			key: resolve('key'),
			string: resolve('string'),
			escape: resolve('escape'),
			number: resolve('number'),
			boolean: resolve('boolean'),
			punct: resolve('punct'),
		},
	}
}

/**
 * Single-pass JSON tokenizer that classifies property keys, strings, escape sequences,
 * numbers, booleans/null, and punctuation.
 */
export function tokenizeJson(json: string): JsonToken[] {
	const tokens: JsonToken[] = []
	let i = 0
	const len = json.length

	while (i < len) {
		const ch = json[i]

		if (ch === '"') {
			const start = i
			i++
			const segments: Array<{ text: string; isEscape: boolean }> = []
			let segStart = start

			while (i < len) {
				const cur = json[i]
				if (cur === '\\' && i + 1 < len) {
					if (i > segStart) {
						segments.push({ text: json.slice(segStart, i), isEscape: false })
					}
					const escEnd = json[i + 1] === 'u' && i + 6 <= len ? i + 6 : i + 2
					segments.push({ text: json.slice(i, escEnd), isEscape: true })
					i = escEnd
					segStart = i
					continue
				}
				i++
				if (cur === '"') break
			}

			if (i > segStart) {
				segments.push({ text: json.slice(segStart, i), isEscape: false })
			}

			let look = i
			while (
				look < len &&
				(json[look] === ' ' ||
					json[look] === '\t' ||
					json[look] === '\n' ||
					json[look] === '\r')
			) {
				look++
			}
			const baseKind: JsonTokenKind = json[look] === ':' ? 'key' : 'string'
			for (const seg of segments) {
				tokens.push({
					text: seg.text,
					kind: seg.isEscape ? 'escape' : baseKind,
				})
			}
			continue
		}

		if (ch === '-' || (ch >= '0' && ch <= '9')) {
			const rest = json.slice(i)
			const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(rest)
			if (match) {
				tokens.push({ text: match[0], kind: 'number' })
				i += match[0].length
				continue
			}
		}

		if (ch === 't' || ch === 'f' || ch === 'n') {
			const rest = json.slice(i)
			const match = /^(?:true|false|null)(?![A-Za-z0-9_$])/.exec(rest)
			if (match) {
				tokens.push({ text: match[0], kind: 'boolean' })
				i += match[0].length
				continue
			}
		}

		if (
			ch === '{' ||
			ch === '}' ||
			ch === '[' ||
			ch === ']' ||
			ch === ':' ||
			ch === ','
		) {
			tokens.push({ text: ch, kind: 'punct' })
			i++
			continue
		}

		const start = i
		i++
		while (i < len) {
			const c = json[i]
			if (
				c === '"' ||
				c === '{' ||
				c === '}' ||
				c === '[' ||
				c === ']' ||
				c === ':' ||
				c === ',' ||
				c === '-' ||
				(c >= '0' && c <= '9') ||
				c === 't' ||
				c === 'f' ||
				c === 'n'
			) {
				break
			}
			i++
		}
		tokens.push({ text: json.slice(start, i), kind: 'plain' })
	}

	return tokens
}

/**
 * Resolves token styles against {@link palette} and merges adjacent tokens with identical styles
 * to minimise React Native `<Text>` node count.
 */
export function coalesceStyledRuns(
	tokens: JsonToken[],
	palette: JsonThemePalette,
): StyledRun[] {
	const runs: StyledRun[] = []
	for (const token of tokens) {
		const style = palette.styles[token.kind]
		const prev = runs[runs.length - 1]
		if (
			prev &&
			prev.style.color === style.color &&
			prev.style.bold === style.bold &&
			prev.style.italic === style.italic &&
			prev.style.underline === style.underline
		) {
			prev.text += token.text
		} else {
			runs.push({ text: token.text, style })
		}
	}
	return runs
}

/**
 * Parses `#RGB`, `#RGBA`, `#RRGGBB`, or `#RRGGBBAA` into a signed 32-bit Android ARGB int.
 */
export function parseHexToArgb(
	hex: string | undefined,
	fallback: number,
): number {
	if (!hex) return fallback | 0
	let body = hex.trim().startsWith('#') ? hex.trim().slice(1) : ''
	if (body.length === 3 || body.length === 4) {
		body = body.replace(/./g, digit => digit + digit)
	}
	if (body.length === 6) body += 'ff'
	if (body.length !== 8 || !/^[\da-f]+$/i.test(body)) return fallback | 0
	return (
		(Number.parseInt(body.slice(6), 16) << 24) |
		Number.parseInt(body.slice(0, 6), 16)
	)
}

/**
 * Serialises highlighted runs into the flat `[start, end, argb, styleFlags]` JSON payload
 * consumed by the native `com.tdortman.shiki.openViewer` dialog.
 */
export function buildNativeViewerPayload(
	title: string,
	content: string,
	palette: JsonThemePalette,
	runs: StyledRun[] | null,
): string {
	const fg = parseHexToArgb(palette.fg, 0xffe6edf3)
	const bg = parseHexToArgb(palette.bg, 0xff1e1f22)
	const spans: number[] = []

	if (runs) {
		let offset = 0
		for (const run of runs) {
			const end = offset + run.text.length
			if (end > offset) {
				const color = parseHexToArgb(run.style.color, fg)
				const styleFlags =
					(run.style.bold ? 1 : 0) |
					(run.style.italic ? 2 : 0) |
					(run.style.underline ? 4 : 0)
				if (color !== fg || styleFlags !== 0) {
					spans.push(offset, end, color, styleFlags)
				}
			}
			offset = end
		}
	}

	return JSON.stringify({ title, content, fg, bg, spans })
}

function validHex(value: string | undefined): string | undefined {
	if (!value) return undefined
	const trimmed = value.trim()
	return /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(trimmed)
		? trimmed
		: undefined
}

function collectTokenRules(theme: Record<string, unknown>): RawTokenRule[] {
	const source = Array.isArray(theme.tokenColors)
		? theme.tokenColors
		: Array.isArray(theme.settings)
			? theme.settings
			: []
	return source.filter(
		(item): item is RawTokenRule =>
			typeof item === 'object' && item !== null && !Array.isArray(item),
	)
}

function findGlobalRuleStyle(theme: Record<string, unknown>): {
	foreground?: string
	background?: string
} {
	for (const rule of collectTokenRules(theme)) {
		if (
			rule.scope === undefined &&
			typeof rule.settings === 'object' &&
			rule.settings !== null
		) {
			return {
				foreground:
					typeof rule.settings.foreground === 'string'
						? rule.settings.foreground
						: undefined,
				background:
					typeof rule.settings.background === 'string'
						? rule.settings.background
						: undefined,
			}
		}
	}
	return {}
}

function scopeMatches(scope: string, selector: string): boolean {
	return scope === selector || scope.startsWith(`${selector}.`)
}

/**
 * Matches a TextMate selector (with optional space-separated ancestor scopes) against a token's
 * scope stack, matching `vscode-textmate` semantics: every ancestor must match an earlier scope
 * in order, so legacy Atom `>` selectors and unrelated ancestor rules never false-match.
 */
function scoreSelectorAgainstStack(
	rawSelector: string,
	stack: readonly string[],
): number {
	const parts = rawSelector.trim().split(/\s+/).filter(Boolean)
	if (!parts.length) return -1

	const leafSelector = parts[parts.length - 1]
	let best = -1

	for (let leafIdx = stack.length - 1; leafIdx >= 0; leafIdx--) {
		if (!scopeMatches(stack[leafIdx], leafSelector)) continue

		// Walk ancestor selectors backwards against earlier scopes in the stack.
		let stackIdx = leafIdx - 1
		let partIdx = parts.length - 2
		while (partIdx >= 0 && stackIdx >= 0) {
			if (scopeMatches(stack[stackIdx], parts[partIdx])) partIdx--
			stackIdx--
		}
		if (partIdx >= 0) continue

		// Deeper stack scope > longer leaf prefix > more ancestor parts (matches vscode-textmate).
		const score = leafIdx * 10_000 + leafSelector.length * 16 + parts.length
		if (score > best) best = score
	}

	return best
}

function matchScopeStack(
	rules: RawTokenRule[],
	stack: readonly string[],
): JsonStyle {
	let bestColorScore = -1
	let bestColor: string | undefined
	let bestFontScore = -1
	let bestFontStyle: string | undefined

	for (const rule of rules) {
		if (
			!rule.scope ||
			typeof rule.settings !== 'object' ||
			rule.settings === null
		) {
			continue
		}
		const scopes = Array.isArray(rule.scope)
			? rule.scope
			: rule.scope.split(',').map(s => s.trim())

		let ruleScore = -1
		for (const selector of scopes) {
			const score = scoreSelectorAgainstStack(selector, stack)
			if (score > ruleScore) ruleScore = score
		}
		if (ruleScore < 0) continue

		const color = validHex(rule.settings.foreground)
		if (color && ruleScore >= bestColorScore) {
			bestColorScore = ruleScore
			bestColor = color
		}

		if (
			typeof rule.settings.fontStyle === 'string' &&
			ruleScore >= bestFontScore
		) {
			bestFontScore = ruleScore
			bestFontStyle = rule.settings.fontStyle
		}
	}

	return {
		color: bestColor,
		...(bestFontStyle && /\bbold\b/i.test(bestFontStyle) ? { bold: true } : {}),
		...(bestFontStyle && /\bitalic\b/i.test(bestFontStyle)
			? { italic: true }
			: {}),
		...(bestFontStyle && /\bunderline\b/i.test(bestFontStyle)
			? { underline: true }
			: {}),
	}
}
