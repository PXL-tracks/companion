import type { Declaration, Plugin } from 'postcss'

type Rgba = { r: number; g: number; b: number; a: number }
type Role = 'surface' | 'border' | 'text'

const SKIP_MARKER = '.pxl-no-tron'
const CYAN_HUE = 188 / 360
const NEUTRAL_HUE = 198 / 360

const NAMED: Record<string, string> = {
	white: '#ffffff',
	black: '#000000',
	whitesmoke: '#f5f5f5',
	gainsboro: '#dcdcdc',
	lightgray: '#d3d3d3',
	lightgrey: '#d3d3d3',
	silver: '#c0c0c0',
	ghostwhite: '#f8f8ff',
	aliceblue: '#f0f8ff',
	snow: '#fffafa',
}

const COLOR_RE =
	/#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*[\d.]+%?\s*)?\)|\b(?:white|black|whitesmoke|gainsboro|lightgr[ae]y|silver|ghostwhite|aliceblue|snow)\b/g

function parse(token: string): Rgba | null {
	const lower = token.toLowerCase()
	const hex = NAMED[lower] ?? (lower.startsWith('#') ? lower : null)
	if (hex) {
		let h = hex.slice(1)
		if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('')
		const n = (i: number) => parseInt(h.slice(i, i + 2), 16)
		return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 }
	}
	const m = lower.match(/rgba?\(([^)]+)\)/)
	if (!m) return null
	const p = m[1].split(',').map((s) => s.trim())
	const a = p[3] === undefined ? 1 : p[3].endsWith('%') ? parseFloat(p[3]) / 100 : parseFloat(p[3])
	return { r: +p[0], g: +p[1], b: +p[2], a }
}

function toHsl({ r, g, b }: Rgba): [number, number, number] {
	r /= 255
	g /= 255
	b /= 255
	const max = Math.max(r, g, b)
	const min = Math.min(r, g, b)
	const l = (max + min) / 2
	if (max === min) return [0, 0, l]
	const d = max - min
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
	let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
	return [h / 6, s, l]
}

function fromHsl(h: number, s: number, l: number, a: number): string {
	const f = (n: number) => {
		const k = (n + h * 12) % 12
		const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
		return Math.round(c * 255)
	}
	const [r, g, b] = [f(0), f(8), f(4)]
	if (a >= 1) return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
	return `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})`
}

function isBrandRed(h: number, s: number): boolean {
	const deg = h * 360
	return deg > 350 && deg < 358 && s > 0.9
}

function transform(token: string, role: Role | null): string {
	const c = parse(token)
	if (!c) return token
	const [h, s, l] = toHsl(c)

	if (isBrandRed(h, s)) return fromHsl(CYAN_HUE, 1, Math.min(Math.max(l, 0.2), 0.45), c.a)
	if (!role || c.a < 0.5) return token

	const neutral = s < 0.15
	if (role === 'text') {
		if (l >= 0.4) return token
		return fromHsl(neutral ? CYAN_HUE : h, neutral ? 0.6 : Math.min(s, 0.8), 0.92 - l * 0.5, c.a)
	}
	if (l <= 0.6) return token
	const t = (l - 0.6) / 0.4
	const base = role === 'border' ? 0.2 : 0.05
	return fromHsl(neutral ? NEUTRAL_HUE : h, neutral ? (role === 'border' ? 0.6 : 0.45) : Math.min(s, 0.6), base + (1 - t) * 0.13, c.a)
}

function roleOf(prop: string): Role | null {
	const p = prop.toLowerCase()
	if (p.startsWith('--')) {
		if (/bg|background/.test(p)) return 'surface'
		if (/border/.test(p)) return 'border'
		if (/color$|-color-|emphasis/.test(p)) return 'text'
		return null
	}
	if (p === 'background' || p === 'background-color' || p === 'background-image') return 'surface'
	if (p.startsWith('border') || p.startsWith('outline') || p === 'column-rule-color') return 'border'
	if (p === 'color' || p === 'caret-color' || p === '-webkit-text-fill-color' || p === 'text-decoration-color') return 'text'
	return null
}

function insideSkippedRule(decl: Declaration): boolean {
	let node = decl.parent
	while (node) {
		if (node.type === 'rule' && (node as unknown as { selector: string }).selector.includes(SKIP_MARKER)) return true
		node = node.parent as typeof node
	}
	return false
}

export function pxlTron(enabled = true): Plugin {
	if (!enabled) {
		return {
			postcssPlugin: 'pxl-tron',
			Rule(rule) {
				if (rule.selector.includes(SKIP_MARKER)) rule.remove()
			},
		}
	}
	return {
		postcssPlugin: 'pxl-tron',
		Declaration(decl) {
			if (insideSkippedRule(decl)) return
			const role = roleOf(decl.prop)
			const value = decl.value.replace(COLOR_RE, (token) => transform(token, role))
			if (value !== decl.value) decl.value = value
		},
	}
}
