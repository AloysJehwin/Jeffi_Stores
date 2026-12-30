import { paletteFrom } from '@jeffi/site-blocks'
import { uiStyle, type UiStyleId } from '../../studio/ui-styles'
import type { StudioTheme } from '../../studio/types'
import { INK, THEME_PALETTES, contrastRatio, type ThemePalette, type ThemeStyleId } from '../catalog'

// Every look's palettes and which text sits on which fill: the five store-theme styles' own (catalog.ts) and five
// looks only the ready-made Showcase designs wear. A look's palettes share one lightness profile, so its section
// versions can fix their ink; every pair is checked at AA (lookIssues, tests).

type Shade = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900
type Ref = 'white' | `${'primary' | 'accent' | 'secondary'}-${Shade}`
export interface LookInk {
  rule: string
  pairs: [text: Ref, on: Ref][]
}

const pal = (name: string, primary: string, accent: string, neutral: string): ThemePalette => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, primary, accent, neutral })

type ShowcaseOnly = Exclude<UiStyleId, ThemeStyleId>

const MORE_PALETTES: Record<ShowcaseOnly, ThemePalette[]> = {
  editorial: [
    pal('Newsprint', '#262626', '#c2410c', '#171717'),
    pal('Oxblood', '#8b1e2d', '#a16207', '#1c1917'),
    pal('Forest', '#1f5f3f', '#b45309', '#14201a'),
    pal('Navy', '#1e3a8a', '#be123c', '#0f172a'),
    pal('Plum', '#6b2d5c', '#0f766e', '#1e1520'),
  ],
  poster: [
    pal('Signal', '#e11d48', '#facc15', '#0c0a09'),
    pal('Ultramarine', '#2741d9', '#a3e635', '#0a0a14'),
    pal('Jungle', '#15803d', '#fb923c', '#0a0f0c'),
    pal('Magenta', '#c026d3', '#22d3ee', '#0a0a0a'),
    pal('Tangerine', '#ea580c', '#38bdf8', '#0c0a09'),
  ],
  crafted: [
    pal('Terracotta', '#c2410c', '#4d7c0f', '#292524'),
    pal('Olive', '#5b6b1f', '#b45309', '#1c1917'),
    pal('Indigo Dye', '#3730a3', '#c2410c', '#1e1b4b'),
    pal('Clay Rose', '#be123c', '#a16207', '#292524'),
    pal('Honey', '#b45309', '#0f766e', '#292524'),
  ],
  bazaar: [
    pal('Marigold', '#ea580c', '#facc15', '#1c1917'),
    pal('Peacock', '#0e7490', '#fbbf24', '#082f49'),
    pal('Chilli', '#dc2626', '#fde047', '#1c1917'),
    pal('Emerald', '#047857', '#fbbf24', '#022c22'),
    pal('Royal', '#6d28d9', '#fb923c', '#1e1b4b'),
  ],
  soft: [
    pal('Lavender', '#8b5cf6', '#db2777', '#1e1b4b'),
    pal('Coral', '#f0643f', '#0d9488', '#2a1a14'),
    pal('Sage', '#5f8f6f', '#8b5cf6', '#17241c'),
    pal('Sky', '#3b8fd9', '#db2777', '#0c2a4a'),
    pal('Rose', '#e0577a', '#7c3aed', '#2b1420'),
  ],
}

const MORE_INK: Record<ShowcaseOnly, LookInk> = {
  editorial: {
    rule: 'A light paper page (bg-surface, white) with thin rules (border-secondary-900, border-border-default). Text in text-secondary-900; coloured text and rules in text-primary-700 or border-primary-700. Buttons outlined (border border-secondary-900 text-secondary-900) or filled bg-primary-700 with text-white. Dark bands bg-secondary-900 with text-white. Tinted boxes bg-primary-50 with text-secondary-900. The accent is a small detail only: text-accent-700 on light.',
    pairs: [['white', 'primary-700'], ['primary-700', 'white'], ['accent-700', 'white'], ['white', 'secondary-900'], ['secondary-900', 'primary-50']],
  },
  poster: {
    rule: 'Colour-blocked bands with hard edges. Bright bands bg-primary-700 or dark bands bg-secondary-900, both with text-white; loud blocks bg-accent-400 with text-secondary-900; light bands bg-surface with text-secondary-900 and huge display words in text-primary-700. On dark bands, bright words in text-accent-400. Buttons solid and square.',
    pairs: [['white', 'secondary-900'], ['secondary-900', 'accent-400'], ['primary-700', 'white'], ['white', 'primary-700'], ['accent-400', 'secondary-900']],
  },
  crafted: {
    rule: 'A warm light page with tinted bands (bg-primary-50, bg-accent-50, bg-accent-100). Headings text-secondary-900; coloured text text-primary-700 or text-accent-700. Buttons bg-primary-700 (hover:bg-primary-800) with text-white, or outlined border-primary-700 text-primary-700. Dark bands bg-secondary-900 with text-white.',
    pairs: [['white', 'primary-700'], ['primary-700', 'primary-50'], ['accent-700', 'primary-50'], ['secondary-900', 'accent-100'], ['white', 'secondary-900']],
  },
  bazaar: {
    rule: 'Strong colour bands and tidy dense rows. Bands bg-primary-700 with text-white; badges and highlights bg-accent-400 with text-secondary-900; light rows bg-surface or bg-primary-50 with text-secondary-900; prices and links text-primary-700. Dark strips bg-secondary-900 with text-white.',
    pairs: [['white', 'primary-700'], ['secondary-900', 'accent-400'], ['primary-700', 'white'], ['primary-700', 'primary-50'], ['white', 'secondary-900']],
  },
  soft: {
    rule: 'A calm light page with pastel tints (bg-primary-50, bg-accent-50, bg-primary-100). White rounded cards with gentle shadows (shadow-md shadow-primary-900/5). Buttons bg-primary-700 (hover:bg-primary-800) with text-white, or bg-white with text-primary-700. Headings text-secondary-900; coloured text text-primary-700 or text-accent-700.',
    pairs: [['white', 'primary-700'], ['primary-700', 'white'], ['primary-700', 'primary-50'], ['accent-700', 'accent-50'], ['secondary-900', 'primary-100']],
  },
}

export const LOOK_PALETTES: Record<UiStyleId, ThemePalette[]> = { ...THEME_PALETTES, ...MORE_PALETTES }
export const LOOK_INK: Record<UiStyleId, LookInk> = { ...INK, ...MORE_INK }

export const lookPalette = (look: UiStyleId, id: unknown): ThemePalette | null => LOOK_PALETTES[look].find(p => p.id === id) ?? null

/** A Showcase page's theme in a look and one of its palettes: the palette, the look's fonts in turn, its shape tokens. */
export function lookTokens(look: UiStyleId, palette: ThemePalette): StudioTheme {
  const st = uiStyle(look)!
  const [fontDisplay, fontBody] = st.fonts[Math.max(0, LOOK_PALETTES[look].indexOf(palette)) % st.fonts.length]
  return { primary: palette.primary, accent: palette.accent, neutral: palette.neutral, fontDisplay, fontBody, ...st.tokens }
}

export function colourOf(ref: Ref, p: ThemePalette): string {
  if (ref === 'white') return '#ffffff'
  const [scale, shade] = ref.split('-') as ['primary' | 'accent' | 'secondary', string]
  return paletteFrom(scale === 'secondary' ? p.neutral : p[scale])[Number(shade) as Shade]
}

/** The look's text-on-fill pairs that fall under AA (4.5:1) in this palette; none for every shipped palette. */
export function lookIssues(look: UiStyleId, p: ThemePalette): string[] {
  return LOOK_INK[look].pairs
    .map(([text, on]) => ({ text, on, ratio: contrastRatio(colourOf(text, p), colourOf(on, p)) }))
    .filter(x => x.ratio < 4.5)
    .map(x => `${x.text} on ${x.on}: ${x.ratio.toFixed(2)}:1`)
}
