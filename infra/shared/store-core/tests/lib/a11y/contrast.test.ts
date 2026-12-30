import { describe, it, expect } from 'vitest'
import { AA_TEXT, AA_LARGE_OR_UI, LIGHT_SURFACES, DARK_SURFACES, accessibleVariant, brandContrast, contrastRatio, readableForeground, relativeLuminance } from '@/lib/a11y/contrast'
import { brandContrastCss } from '@/lib/a11y/brand-css'
import { schemes } from '@jeffi/design-tokens'

describe('contrast helper', () => {
  it('computes known ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1)
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1)
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 3)
  })

  it('picks a readable foreground for light and dark fills', () => {
    expect(contrastRatio(readableForeground('#fde047'), '#fde047')).toBeGreaterThanOrEqual(AA_TEXT)
    expect(contrastRatio(readableForeground('#1e3a8a'), '#1e3a8a')).toBeGreaterThanOrEqual(AA_TEXT)
    expect(readableForeground('#1e3a8a')).toBe('#ffffff')
  })

  it('darkens a pale colour on light surfaces until it reaches the target, keeping the hue', () => {
    const out = accessibleVariant('#fde047', LIGHT_SURFACES, AA_TEXT)
    for (const bg of LIGHT_SURFACES) expect(contrastRatio(out, bg)).toBeGreaterThanOrEqual(AA_TEXT)
    expect(out).not.toBe('#fde047')
  })

  it('lightens a dark colour on dark surfaces', () => {
    const out = accessibleVariant('#1e3a8a', DARK_SURFACES, AA_TEXT)
    for (const bg of DARK_SURFACES) expect(contrastRatio(out, bg)).toBeGreaterThanOrEqual(AA_TEXT)
  })

  it('leaves a colour that already passes alone', () => {
    expect(accessibleVariant('#111827', LIGHT_SURFACES, AA_TEXT).toLowerCase()).toBe('#111827')
  })

  it('reports whether a brand colour passes 3:1 on light surfaces', () => {
    expect(brandContrast('#fde047').passes).toBe(false)
    expect(brandContrast('#1e3a8a').passes).toBe(true)
    expect(brandContrast('#fde047').uiLight).toBeTruthy()
  })
})

describe('brandContrastCss', () => {
  it('emits readable text and ui variables per brand colour, light and dark', () => {
    const css = brandContrastCss({ primary: '#fde047', accent: '#1e3a8a' } as any, '.scope')
    expect(css).toContain('.scope')
    expect(css).toContain('--primary-text')
    expect(css).toContain('--accent-ui')
    expect(css).toContain('--on-primary-500')
    expect(css).toContain('.dark')
  })
})

describe('default design-token schemes', () => {
  const light = (schemes as any).light
  const dark = (schemes as any).dark
  const check = (s: any, surfaces: readonly string[]) => {
    for (const bg of surfaces) {
      expect(contrastRatio(s.foregroundMuted, bg)).toBeGreaterThanOrEqual(AA_TEXT)
      expect(contrastRatio(s.primaryText, bg)).toBeGreaterThanOrEqual(AA_TEXT)
      expect(contrastRatio(s.accentText, bg)).toBeGreaterThanOrEqual(AA_TEXT)
      expect(contrastRatio(s.borderSecondary, bg)).toBeGreaterThanOrEqual(AA_LARGE_OR_UI)
    }
  }
  it('passes in light', () => check(light, LIGHT_SURFACES))
  it('passes in dark', () => check(dark, DARK_SURFACES))
})
