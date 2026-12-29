import 'server-only'
import { normalizeTheme, type ThemeTokens } from '@jeffi/site-blocks'
import { THEME_PALETTES, paletteIssues, parseThemeId, themeIdOf, themeTokens, type ThemePalette, type ThemeStyleId } from '@/lib/site/themes/catalog'
import { themeAvailability } from '@/lib/site/themes/pages'
import type { ShopTrade } from '@controller/lib/outreach/shops/model'
import type { PreviewLook } from './model'

// The look of a store preview: a ready-made design that suits the trade, in the shop's own colours. No AI.

/** The designs that suit a trade, the best first; the shop's name picks among them, so neighbours differ. */
const STYLES: Record<ShopTrade, ThemeStyleId[]> = {
  clothes: ['minimalist', 'glass'],
  shoes: ['brutalist', 'minimalist'],
  jewellery: ['minimalist', 'glass'],
  beauty: ['glass', 'minimalist'],
  gifts: ['glass', 'brutalist'],
  home: ['minimalist', 'glass'],
  food: ['minimalist', 'glass'],
  grocery: ['glass', 'brutalist'],
  electronics: ['glass', 'brutalist'],
  hardware: ['brutalist', 'minimalist'],
  books: ['minimalist', 'glass'],
  sports: ['brutalist', 'glass'],
  music: ['brutalist', 'glass'],
  baby: ['glass', 'minimalist'],
  pets: ['glass', 'brutalist'],
  garden: ['minimalist', 'glass'],
  auto: ['brutalist', 'glass'],
}

/** The way a shop's colours are told. The longer name wins: "sky blue" is not "blue". */
const WORDS: Record<string, string> = {
  red: '#c8202f', maroon: '#7b1e3a', burgundy: '#6d1a36', wine: '#6d1a36', pink: '#d6336c', 'rose gold': '#b76e79', peach: '#f0a07c', coral: '#ee6c4d',
  orange: '#e8590c', saffron: '#ee8a00', mustard: '#c9950c', yellow: '#f2b705', gold: '#c9a24e', golden: '#c9a24e', copper: '#b06a3b', bronze: '#96652f',
  brown: '#7a4a2b', chocolate: '#5b3420', beige: '#c8b08a', cream: '#d9c7a0', green: '#2b8a3e', 'light green': '#5fae5b', 'dark green': '#1b5e3a', 'bottle green': '#14523c',
  olive: '#6b7a2b', mint: '#3cb99a', teal: '#0f766e', turquoise: '#17a2a8', blue: '#1c64d1', 'sky blue': '#3b9edb', 'light blue': '#3b9edb',
  'royal blue': '#2348c7', 'dark blue': '#14315e', navy: '#14315e', 'navy blue': '#14315e', indigo: '#3f3fa8', purple: '#6f42c1', violet: '#6f42c1',
  lavender: '#9f86d9', lilac: '#a78bca', grey: '#5f6b76', gray: '#5f6b76', silver: '#8e99a3', black: '#161616',
}
const NAMES = Object.keys(WORDS).sort((a, b) => b.length - a.length)
const TOLD = new RegExp(`#(?:[0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-f])|(?<![\\p{L}#])(?:${NAMES.join('|')})(?!\\p{L})`, 'giu')

/** The colours a text names, as #rrggbb, in the order told; white is every design's page colour and says nothing. */
export function coloursIn(text: string | null | undefined): string[] {
  const out = [...String(text ?? '').matchAll(TOLD)].map(([m]) => {
    const v = m.toLowerCase()
    return v[0] !== '#' ? WORDS[v] : v.length === 4 ? `#${[...v.slice(1)].map(c => c + c).join('')}` : v
  })
  return [...new Set(out)].filter(c => c !== '#ffffff')
}

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const mix = (hex: string, to: 0 | 255, t: number) => `#${rgb(hex).map(v => Math.round(v + (to - v) * t).toString(16).padStart(2, '0')).join('')}`

/** The colour as this design can wear it: as told, or as little lighter or darker as its text stays readable. `by`: how far it moved. */
function worn(style: ThemeStyleId, palette: ThemePalette, slot: 'primary' | 'accent', colour: string): { colour: string; by: number } | null {
  const readable = (c: string) => !paletteIssues(style, { ...palette, [slot]: c }).some(issue => issue.includes(slot))
  for (let step = 0; step <= 16; step++) {
    const by = step * 0.05
    for (const to of [0, 255] as const) {
      const c = step ? mix(colour, to, by) : colour
      if (readable(c)) return { colour: c, by }
    }
  }
  return null
}

/** The design's palette nearest to a colour, so the rest of it (the accent, the fonts) suits it. */
function nearest(style: ThemeStyleId, colour: string): ThemePalette {
  const far = (p: ThemePalette) => rgb(p.primary).reduce((sum, v, i) => sum + (v - rgb(colour)[i]) ** 2, 0)
  return [...THEME_PALETTES[style]].sort((a, b) => far(a) - far(b))[0]
}

const hash = (s: string) => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/** Colours moved further than this no longer look like the shop's own. */
const CLOSE = 0.15

/** The design and colours of a preview. The same shop always gets the same look. */
export function pickLook(o: { name: string; trade: ShopTrade; colours?: string | null; theme?: string | null; logo?: string | null }): PreviewLook {
  const seed = hash(o.name.toLowerCase())
  const ready = new Set(Object.keys(themeAvailability('store')))
  const asked = parseThemeId(o.theme)
  const suit = STYLES[o.trade].filter(s => ready.has(s))
  const turned = suit.map((_, i) => suit[(i + seed) % suit.length])
  const told = coloursIn(o.colours)
  const paletteOf = (style: ThemeStyleId) => (told[0] ? nearest(style, told[0]) : THEME_PALETTES[style][(seed >>> 8) % THEME_PALETTES[style].length])
  const options = (asked && ready.has(asked.style) ? [asked] : turned.map(style => ({ style, palette: paletteOf(style) }))).map(t => {
    const primary = told[0] ? worn(t.style, t.palette, 'primary', told[0]) : null
    const accent = told[1] ? worn(t.style, t.palette, 'accent', told[1]) : null
    const far = Math.max(told[0] ? (primary?.by ?? 1) : 0, told[1] ? (accent?.by ?? 1) : 0)
    return { ...t, primary, accent, far }
  })
  const pick = options.find(x => x.far <= CLOSE) ?? options.sort((a, b) => a.far - b.far)[0]
  return {
    theme: themeIdOf(pick.style, pick.palette.id),
    ...(pick.primary ? { primary: pick.primary.colour } : {}),
    ...(pick.accent ? { accent: pick.accent.colour } : {}),
    ...(o.logo ? { logo: o.logo } : {}),
  }
}

/** The theme tokens a look stands for: the design's fonts and shapes, the shop's colours over its own. */
export function lookTheme(look: PreviewLook): { style: ThemeStyleId; theme: ThemeTokens } | null {
  const t = parseThemeId(look.theme)
  if (!t) return null
  const { primary, accent } = look
  return { style: t.style, theme: normalizeTheme({ ...themeTokens(t.style, t.palette), ...(primary ? { primary } : {}), ...(accent ? { accent } : {}) }) }
}
