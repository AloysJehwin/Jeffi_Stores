import { normalizeTheme, paletteFrom, type ThemeTokens } from '@jeffi/site-blocks'

// A site's own mark where it has no logo: the first two letters of its name on a gradient of its theme's colours, with
// an accent ring and dot. One drawing for the browser tab, the home screen, the header and footer, the share card and the
// lists that show sites; a logo of their own replaces it everywhere. markDrawing() is the drawing as data: markSvg()
// writes it out (an icon file, an <img>), BusinessMark draws it in the page in the page's own theme variables.

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const LETTER = /^[\p{L}\p{N}]/u
// A virama joins its consonant to the next into one letter (Tamil's pulli shows a dead consonant: a letter of its own).
const JOINS = /[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0C4D\u0CCD\u0D4D]$/u

/** The name's first two letters, whole letters in any script, spaces and signs skipped: "lakshmi stores" → "La", "முருகன்" → "முரு". */
export function monogram(name: string): string {
  const out: string[] = []
  let touching = false
  for (const { segment } of GRAPHEMES.segment((name || '').normalize('NFC'))) {
    const letter = LETTER.test(segment)
    if (letter && touching && JOINS.test(out[out.length - 1])) out[out.length - 1] += segment
    else if (letter) {
      if (out.length === 2) break
      out.push(segment)
    }
    touching = letter
  }
  if (out[0]) {
    const up = out[0].toUpperCase()
    if (up.length === out[0].length) out[0] = up
  }
  return out.join('')
}

export interface MarkPaint {
  from: string
  to: string
  accent: string
  ink: string
}

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
const luminance = (hex: string) => rgb(hex).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
const INK_DARK = '#111827'
// The same choice as site-blocks' --on-primary-600: white, or near-black on a light brand colour.
const inkOn = (hex: string) => {
  const l = luminance(hex) + 0.05
  return 1.05 / l >= l / (luminance(INK_DARK) + 0.05) ? '#ffffff' : INK_DARK
}

/** The mark's colours from a site's theme, as hex. */
export function markPaint(theme?: Partial<ThemeTokens> | null): MarkPaint {
  const t = normalizeTheme(theme)
  const p = paletteFrom(t.primary)
  return { from: p[500], to: p[800], accent: paletteFrom(t.accent)[300], ink: inkOn(p[600]) }
}

/** The same colours read from the page's theme variables (site-blocks' themeCssVars), for a mark drawn in the page. */
export const PAGE_PAINT: MarkPaint = { from: 'rgb(var(--c-primary-500))', to: 'rgb(var(--c-primary-800))', accent: 'rgb(var(--c-accent-300))', ink: 'var(--on-primary-600, #ffffff)' }

const SYSTEM_FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', Arial, sans-serif"

/** One element of the drawing: SVG attribute names as written in SVG, colours in `style` (CSS variables work there). */
export interface MarkNode {
  tag: string
  attrs: Record<string, string | number>
  style?: Record<string, string>
  children?: (MarkNode | string)[]
}

/** Letter size on the 64-unit square: Latin pairs larger, joined letters (many code points) smaller so two always fit. */
export const letterSize = (letters: string) => (/^[\p{Script=Latin}\p{N}]*$/u.test(letters) ? 28 : [...letters].length > 4 ? 20 : 24)

export interface MarkOptions {
  /** Unique in the page where it is drawn inline (gradient and clip references). */
  id?: string
  /** Rounded corners of its own; off where the page's box or the phone shapes it. */
  round?: boolean
  font?: string
  /** Width and height in pixels (an image file); else it fills its box. */
  px?: number
}

/** The drawing on a 64×64 square. Without letters, the shapes alone (an image under letters drawn by other means). */
export function markDrawing(letters: string, paint: MarkPaint, opts: MarkOptions = {}): MarkNode {
  const id = opts.id || 'mark'
  const shapes: MarkNode[] = [
    { tag: 'rect', attrs: { width: 64, height: 64 }, style: { fill: `url(#${id}-g)` } },
    { tag: 'circle', attrs: { cx: 6, cy: 6, r: 24 }, style: { fill: '#ffffff', 'fill-opacity': '0.1' } },
    { tag: 'circle', attrs: { cx: 64, cy: 64, r: 20 }, style: { fill: 'none', stroke: paint.accent, 'stroke-width': '5' } },
    { tag: 'circle', attrs: { cx: 15, cy: 15, r: 3 }, style: { fill: paint.accent } },
  ]
  const defs: MarkNode[] = [
    {
      tag: 'linearGradient',
      attrs: { id: `${id}-g`, x1: 0, y1: 0, x2: 1, y2: 1 },
      children: [
        { tag: 'stop', attrs: { offset: 0 }, style: { 'stop-color': paint.from } },
        { tag: 'stop', attrs: { offset: 1 }, style: { 'stop-color': paint.to } },
      ],
    },
  ]
  if (opts.round) defs.push({ tag: 'clipPath', attrs: { id: `${id}-c` }, children: [{ tag: 'rect', attrs: { width: 64, height: 64, rx: 14 } }] })
  const body: (MarkNode | string)[] = [{ tag: 'defs', attrs: {}, children: defs }, opts.round ? { tag: 'g', attrs: { 'clip-path': `url(#${id}-c)` }, children: shapes } : { tag: 'g', attrs: {}, children: shapes }]
  if (letters)
    body.push({
      tag: 'text',
      attrs: { x: 32, y: 32, dy: '0.35em', 'text-anchor': 'middle', 'font-size': letterSize(letters), 'font-weight': 700 },
      style: { fill: paint.ink, 'font-family': opts.font || SYSTEM_FONT },
      children: [letters],
    })
  const size = opts.px ?? '100%'
  return { tag: 'svg', attrs: { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 64 64', width: size, height: size }, children: body }
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const css = (style: Record<string, string>) => Object.entries(style).map(([k, v]) => `${k}:${v}`).join(';')

function write(n: MarkNode | string): string {
  if (typeof n === 'string') return esc(n)
  const attrs = Object.entries(n.attrs).map(([k, v]) => ` ${k}="${esc(String(v))}"`).join('')
  const style = n.style ? ` style="${esc(css(n.style))}"` : ''
  const inner = (n.children ?? []).map(write).join('')
  return `<${n.tag}${attrs}${style}${inner ? `>${inner}</${n.tag}>` : '/>'}`
}

/** The drawing as an SVG file. */
export const markSvg = (letters: string, paint: MarkPaint, opts: MarkOptions = {}) => write(markDrawing(letters, paint, opts))

/** A site's mark as a data: URL, for a tab icon or an <img> (lists of sites): rounded, in the theme's colours. */
export const markDataUrl = (name: string, theme?: Partial<ThemeTokens> | null) =>
  `data:image/svg+xml,${encodeURIComponent(markSvg(monogram(name), markPaint(theme), { round: true, px: 64 }))}`
