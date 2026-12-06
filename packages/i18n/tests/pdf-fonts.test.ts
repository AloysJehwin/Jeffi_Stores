import { describe, it, expect } from 'vitest'
import { applyScriptFonts, drawableLocale, localeScript, scriptOf, scriptsIn, type ScriptFont } from '../src/pdf-fonts'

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
  })
})
