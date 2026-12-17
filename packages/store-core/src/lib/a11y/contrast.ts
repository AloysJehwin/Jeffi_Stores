// WCAG 2.x colour maths, pure: relative luminance, contrast ratio, a readable foreground for any fill, and an
// accessible variant of a brand colour that keeps its hue. Hex in, hex out (#rrggbb).

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

export const AA_TEXT = 4.5
export const AA_LARGE_OR_UI = 3
export const INK_DARK = '#111827'
export const INK_LIGHT = '#ffffff'

/** The surfaces a brand colour sits on as text: the lightest and darkest of each scheme (design-tokens). */
export const LIGHT_SURFACES = ['#ffffff', '#f9fafb', '#f3f4f6'] as const
export const DARK_SURFACES = ['#1a1b23', '#24252f', '#2e303b'] as const

export function parseHex(hex: string): [number, number, number] | null {
  if (typeof hex !== 'string' || !HEX.test(hex)) return null
  const h = hex.slice(1)
  const full = h.length === 3 ? [...h].map(c => c + c).join('') : h
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) as [number, number, number]
}

const toHex = (c: number[]) =>
  `#${c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  const rgb = parseHex(hex)
  if (!rgb) return 0
  const [r, g, b] = rgb.map(v => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const x = relativeLuminance(a)
  const y = relativeLuminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/**
 * The text colour for a fill: near-black or white, whichever reads better, and pure black when neither reaches
 * `min` (only mid-tones, where black still gives the best ratio available).
 */
export function readableForeground(bg: string, min = AA_TEXT): string {
  const dark = contrastRatio(INK_DARK, bg)
  const light = contrastRatio(INK_LIGHT, bg)
  const best = dark >= light ? INK_DARK : INK_LIGHT
  if (Math.max(dark, light) >= min) return best
  return contrastRatio('#000000', bg) >= contrastRatio('#ffffff', bg) ? '#000000' : '#ffffff'
}

const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t)

/**
 * A variant of `hex` that reaches `min` contrast against every colour in `backgrounds`: the colour itself when it
 * already does, else the least change toward black (on light backgrounds) or white (on dark ones), so the hue stays.
 */
export function accessibleVariant(hex: string, backgrounds: readonly string[], min = AA_TEXT): string {
  const rgb = parseHex(hex)
  if (!rgb) return hex
  const ok = (c: string) => backgrounds.every(bg => contrastRatio(c, bg) >= min)
  if (ok(toHex(rgb))) return toHex(rgb)
  const lightBg = backgrounds.reduce((s, bg) => s + relativeLuminance(bg), 0) / backgrounds.length > 0.4
  const target = lightBg ? [0, 0, 0] : [255, 255, 255]
  let lo = 0
  let hi = 1
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2
    if (ok(toHex(mix(rgb, target, mid)))) hi = mid
    else lo = mid
  }
  return toHex(mix(rgb, target, hi))
}

export interface BrandContrast {
  /** Text colour on a solid fill of the brand colour. */
  on: string
  /** The brand colour as text on the light surfaces (4.5:1). */
  textLight: string
  /** The brand colour as text on the dark surfaces (4.5:1). */
  textDark: string
  /** The brand colour for borders, focus rings and icons on the light surfaces (3:1). */
  uiLight: string
  /** Same on the dark surfaces. */
  uiDark: string
  /** Contrast of the colour as picked against the weakest light surface. */
  ratio: number
  /** Whether the colour as picked already reaches 3:1 there, enough for borders, rings and icons. */
  passes: boolean
}

/** Everything a brand colour needs to stay readable wherever the storefront uses it. */
export function brandContrast(hex: string): BrandContrast {
  const ratio = Math.min(...LIGHT_SURFACES.map(bg => contrastRatio(hex, bg)))
  return {
    on: readableForeground(hex),
    textLight: accessibleVariant(hex, LIGHT_SURFACES, AA_TEXT),
    textDark: accessibleVariant(hex, DARK_SURFACES, AA_TEXT),
    uiLight: accessibleVariant(hex, LIGHT_SURFACES, AA_LARGE_OR_UI),
    uiDark: accessibleVariant(hex, DARK_SURFACES, AA_LARGE_OR_UI),
    ratio,
    passes: ratio >= AA_LARGE_OR_UI,
  }
}
