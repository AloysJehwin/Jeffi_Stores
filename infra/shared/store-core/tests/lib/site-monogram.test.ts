import { describe, it, expect } from 'vitest'
import { letterSize, markDataUrl, markDrawing, markPaint, markSvg, monogram, PAGE_PAINT } from '@/lib/site/monogram'
import { paletteFrom } from '@jeffi/site-blocks'

// A site's mark without a logo: two whole letters of the name in its theme's colours, one drawing for icons and pages.

describe('site mark', () => {
  it('takes the first two letters, skipping spaces and signs, the first in capitals', () => {
    expect(monogram('lakshmi stores')).toBe('La')
    expect(monogram('ABC Traders')).toBe('AB')
    expect(monogram('  #1 Mobiles')).toBe('1M')
    expect(monogram('K Ravi & Sons')).toBe('KR')
    expect(monogram('محمد')).toBe('مح')
    expect(monogram('🙂 ✨')).toBe('')
    expect(monogram('')).toBe('')
  })

  it('keeps whole letters in Indian scripts: vowel signs and joined consonants stay with their letter', () => {
    expect(monogram('முருகன் ஸ்டோர்ஸ்')).toBe('முரு')
    expect(monogram('श्री गणेश')).toBe('श्रीग')
    expect(monogram('क्षत्रिय')).toBe('क्षत्रि')
    expect(monogram('ಕನ್ನಡ')).toBe('ಕನ್ನ')
  })

  it('sizes the letters so two always fit', () => {
    expect(letterSize('La')).toBe(28)
    expect(letterSize('முரு')).toBe(24)
    expect(letterSize('श्रीग')).toBe(20)
  })

  it("paints with the theme: its primary's 500 to 800, accent 300, and ink that reads on it", () => {
    const dark = markPaint({ primary: '#1e3a8a', accent: '#f59e0b' })
    expect(dark).toEqual({ from: paletteFrom('#1e3a8a')[500], to: paletteFrom('#1e3a8a')[800], accent: paletteFrom('#f59e0b')[300], ink: '#ffffff' })
    expect(markPaint({ primary: '#fde047' }).ink).toBe('#111827')
    expect(markPaint(null).from).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('draws the shapes alone without letters, and writes letters escaped', () => {
    const shapes = markDrawing('', PAGE_PAINT)
    expect(JSON.stringify(shapes)).not.toContain('"text"')
    expect(JSON.stringify(shapes)).toContain('var(--c-primary-500)')
    const svg = markSvg('<&', markPaint(null), { round: true, px: 64 })
    expect(svg).toContain('&#60;&#38;')
    expect(svg).toContain('rx="14"')
    expect(svg).toContain('width="64"')
  })

  it('makes a tab icon in the theme colours as a data URL', () => {
    const url = markDataUrl('Latte Cafe', { primary: '#336699', accent: '#ff8800' })
    expect(url.startsWith('data:image/svg+xml,')).toBe(true)
    const svg = decodeURIComponent(url.slice('data:image/svg+xml,'.length))
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
    expect(svg).toContain('>La</text>')
    expect(svg).toContain(paletteFrom('#336699')[500])
  })
})
