import { paletteFrom } from '@jeffi/site-blocks'
import { brandContrast, readableForeground } from './contrast'

// The accessible companions of a store theme's brand colours, as CSS appended after the theme's own variables:
// `--on-*` (text on the 500 and 600 fills), `--*-text` (links and text in the brand colour) and `--*-ui` (borders,
// rings). The merchant's colour stays on fills; only text and thin UI parts move, and only as far as they must.
// Dark mode gets its own set, since the page behind the text is dark there.
export function brandContrastCss(theme: { primary: string; accent: string }, scope = 'body.site-theme.site-theme'): string {
  const light: string[] = []
  const dark: string[] = []
  for (const [name, hex] of [['primary', theme.primary], ['accent', theme.accent]] as const) {
    const scale = paletteFrom(hex)
    const c = brandContrast(scale[500])
    light.push(
      `--on-${name}-500:${readableForeground(scale[500])}`,
      `--on-${name}-600:${readableForeground(scale[600])}`,
      `--${name}-text:${brandContrast(scale[600]).textLight}`,
      `--${name}-ui:${c.uiLight}`
    )
    dark.push(`--${name}-text:${brandContrast(scale[500]).textDark}`, `--${name}-ui:${c.uiDark}`)
  }
  return `${scope}{${light.join(';')}}.dark ${scope}{${dark.join(';')}}`
}
