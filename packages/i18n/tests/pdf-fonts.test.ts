import { describe, it, expect } from 'vitest'
import { applyScriptFonts, drawableLocale, localeScript, scriptOf, scriptsIn, winAnsiText, type ScriptFont } from '../src/pdf-fonts'

const devanagari: ScriptFont = { script: 'Devanagari', family: 'NotoSansDevanagari', regular: '/f/Dev-Regular.ttf', bold: '/f/Dev-Bold.ttf' }

describe('pdf fonts', () => {
  it('finds the scripts a document needs: its language and its own data', () => {
    expect(scriptOf('नमस्ते')).toBe('Devanagari')
    expect(scriptOf('Hello')).toBeNull()
    expect(localeScript('ta')).toBe('Tamil')
    expect(localeScript('en')).toBeNull()
    expect(scriptsIn('ta', { name: 'राम' })).toEqual(['Devanagari', 'Tamil'])
    expect(scriptsIn('en', { name: 'Ram', logo: { type: 'Buffer', data: [2325] } })).toEqual([])
  })

  it('draws a language only once its font is loaded, else English', () => {
    expect(drawableLocale('hi', [devanagari])).toBe('hi')
    expect(drawableLocale('mr', [devanagari])).toBe('mr')
    expect(drawableLocale('ta', [devanagari])).toBe('en')
    expect(drawableLocale('en', [])).toBe('en')
  })

  it('draws Indian text in its script font, then puts the chosen font back', () => {
    const calls: string[] = []
    const doc = {
      font(name: string) { calls.push(`font:${name}`); return doc },
      text(value: string) { calls.push(`text:${value}`); return doc },
      widthOfString: () => 0,
      heightOfString: () => 0,
    }
    applyScriptFonts(doc, [devanagari])
    doc.font('Helvetica-Bold')
    doc.text('Total')
    doc.text('कुल')
    expect(calls).toEqual(['font:Helvetica-Bold', 'text:Total', 'font:/f/Dev-Bold.ttf', 'text:कुल', 'font:Helvetica-Bold'])
  })

  it('leaves the document alone without script fonts', () => {
    const doc = { font: () => doc, text: () => doc, widthOfString: () => 0, heightOfString: () => 0 }
    const text = doc.text
    applyScriptFonts(doc, [])
    expect(doc.text).toBe(text)
    applyScriptFonts(doc, [], 'hi')
    applyScriptFonts(doc, [], 'en')
    expect(doc.text).toBe(text)
  })

  it('draws the world languages in Latin letters with the built-in fonts; Arabic documents stay English', () => {
    for (const locale of ['de', 'fr', 'es', 'pt', 'id']) expect(drawableLocale(locale, [])).toBe(locale)
    expect(drawableLocale('ar', [])).toBe('en')
    expect(drawableLocale('ar', [devanagari])).toBe('en')
  })

  it('keeps what a built-in font draws and swaps the spaces and dashes it cannot', () => {
    const letters = 'Größe Straße · déjà · œuvre « Noël » · año ¿qué? · ação · Rücksendung – „ok“ … 12 €'
    expect(winAnsiText(letters)).toBe(letters)
    expect(winAnsiText('1\u202f234,50\u00a0€')).toBe('1\u00a0234,50\u00a0€')
    expect(winAnsiText('10\u2009h\u2011a\u2212b')).toBe('10 h-a-b')
    expect(winAnsiText('Ștefan Doğan')).toBe('Stefan Dogan')
    expect(winAnsiText('₹ कुल')).toBe('₹ कुल')
  })

  it('in a French document a narrow space in a number is drawn and measured as a no-break space', () => {
    const calls: string[] = []
    const doc = {
      font: () => doc,
      text(value: string) { calls.push(value); return doc },
      widthOfString(value: string) { calls.push(value); return 0 },
      heightOfString: () => 0,
    }
    applyScriptFonts(doc, [], 'fr')
    doc.text('1\u202f234,50 €')
    doc.widthOfString('Total\u202f:')
    expect(calls).toEqual(['1\u00a0234,50 €', 'Total\u00a0:'])
  })
})
