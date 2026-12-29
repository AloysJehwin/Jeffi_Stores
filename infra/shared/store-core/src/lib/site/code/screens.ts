import type { CodeValue } from './ast'

// Which class wins at a screen width: the screen variants Tailwind uses, read without a browser (studio lint and
// responsive.ts).

export const SCREEN: Record<string, number> = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 }

export type Token = { states: string[]; min: number; max: number; util: string }
/** A class's variants and utility: `md:group-hover:opacity-100` → from 768, under group-hover, opacity-100. */
export function parseClass(token: string): Token {
  const parts = token.split(/:(?![^[]*\])/)
  const util = parts.pop()!.replace(/^!/, '')
  const states: string[] = []
  let min = 0
  let max = Infinity
  for (const v of parts) {
    if (SCREEN[v]) min = Math.max(min, SCREEN[v])
    else if (v.startsWith('max-') && SCREEN[v.slice(4)]) max = Math.min(max, SCREEN[v.slice(4)])
    else states.push(v)
  }
  return { states, min, max, util }
}

/** A class's screen range and utility (`md:col-span-3` → from 768, col-span-3); null under hover:, dark: and other states. */
export function screenOf(token: string): { min: number; max: number; util: string } | null {
  const t = parseClass(token)
  return t.states.length ? null : { min: t.min, max: t.max, util: t.util }
}
export const utilOf = (c: string) => screenOf(c)?.util ?? ''

/** What the winning class of one kind says at a width: a wider screen variant beats a narrower one, then the later class. */
export function at<T>(classes: string[], width: number, read: (util: string, token: string) => T | undefined): T | undefined {
  let best: T | undefined
  let from = -1
  for (const c of classes) {
    const s = screenOf(c)
    if (!s || s.min > width || width >= s.max || s.min < from) continue
    const v = read(s.util, c)
    if (v !== undefined) {
      best = v
      from = s.min
    }
  }
  return best
}

export const pageWidth = (w: number) => Math.min(w - 32, 1280)
export const MAX_W: Record<string, number> = { xs: 320, sm: 384, md: 448, lg: 512, xl: 576, '2xl': 672, '3xl': 768, '4xl': 896, '5xl': 1024, '6xl': 1152, '7xl': 1280, prose: 600 }

/** A literal class string, or null when the value is built at render (a ternary, a template with data). */
export const literalClass = (v: CodeValue | undefined): string | null => (!v ? '' : v.k === 'lit' && typeof v.v === 'string' ? v.v : null)

export const DISPLAY = /^(block|inline-block|inline|flex|inline-flex|grid|inline-grid|table|flow-root|contents|hidden)$/
export const display = (c: string[], w: number) => at(c, w, u => (DISPLAY.test(u) ? u : undefined)) ?? 'block'

/** A spacing value in px: 4 → 16, [18px] → 18, [2rem] → 32; undefined for full, auto, fractions and the like. */
export function space(v: string): number | undefined {
  if (v === 'px') return 1
  const m = /^\[(\d+(?:\.\d+)?)(px|rem)\]$/.exec(v)
  if (m) return Number(m[1]) * (m[2] === 'rem' ? 16 : 1)
  const n = /^(\d+(?:\.5)?)$/.exec(v)
  return n ? Number(n[1]) * 4 : undefined
}

const FONT: Record<string, [number, number]> = { xs: [12, 16], sm: [14, 20], base: [16, 24], lg: [18, 28], xl: [20, 28], '2xl': [24, 32], '3xl': [30, 36], '4xl': [36, 40], '5xl': [48, 48], '6xl': [60, 60], '7xl': [72, 72], '8xl': [96, 96], '9xl': [128, 128] }
const LEAD: Record<string, number> = { none: 1, tight: 1.25, snug: 1.375, normal: 1.5, relaxed: 1.625, loose: 2 }
export function leadOf(v: string, fs: number): number | undefined {
  if (LEAD[v]) return LEAD[v] * fs
  const px = space(v)
  if (px !== undefined) return px
  const m = /^\[(\d+(?:\.\d+)?)\]$/.exec(v)
  return m ? Number(m[1]) * fs : undefined
}
/** A text-size class's font size and line height (text-sm → 14/20, text-sm/6 → 14/24, text-[15px] → 15/22.5). */
export function fontOf(u: string): { fs: number; lh: number } | undefined {
  const m = /^text-(xs|sm|base|lg|xl|[2-9]xl|\[\d+(?:\.\d+)?(?:px|rem)\])(?:\/(.+))?$/.exec(u)
  if (!m) return undefined
  const named = FONT[m[1]]
  const fs = named ? named[0] : (space(m[1]) ?? 16)
  const lh = (m[2] && leadOf(m[2], fs)) || (named ? named[1] : fs * 1.5)
  return { fs, lh }
}
