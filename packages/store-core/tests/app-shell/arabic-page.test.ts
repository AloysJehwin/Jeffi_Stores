import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

vi.mock('next/font/google', () => {
  const font = (family: string) => () => ({ style: { fontFamily: `'${family}'` } })
  return {
    Noto_Sans_Arabic: font('Noto Sans Arabic'),
    Noto_Sans_Bengali: font('Noto Sans Bengali'),
    Noto_Sans_Devanagari: font('Noto Sans Devanagari'),
    Noto_Sans_Gujarati: font('Noto Sans Gujarati'),
    Noto_Sans_Kannada: font('Noto Sans Kannada'),
    Noto_Sans_Malayalam: font('Noto Sans Malayalam'),
    Noto_Sans_Tamil: font('Noto Sans Tamil'),
    Noto_Sans_Telugu: font('Noto Sans Telugu'),
  }
})

import { scriptFontCss } from '@/app-shell/script-fonts'

const ROOT = join(__dirname, '..', '..', '..', '..')
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')

describe('an Arabic page', () => {
  it('gets Noto Sans Arabic, only for Arabic; the Latin languages get no script font', () => {
    expect(scriptFontCss('ar')).toContain("--font-script:'Noto Sans Arabic'")
    expect(scriptFontCss('hi')).toContain("--font-script:'Noto Sans Devanagari'")
    for (const locale of ['en', 'de', 'fr', 'es', 'pt', 'id']) expect(scriptFontCss(locale)).toBeNull()
    const source = read('packages/store-core/src/app-shell/script-fonts.ts')
    expect(source).toMatch(/Noto_Sans_Arabic\(\{ subsets: \['arabic'\], display: 'swap', preload: false/)
  })

  it('turns tracking and italics off, over themes and inline styles', () => {
    const css = read('packages/store-core/src/styles/globals.css')
    const rule = css.slice(css.indexOf(":root[lang='ar'], :root[lang='ar'] *"))
    expect(rule).toMatch(/^[^}]*letter-spacing: normal !important;/)
    expect(rule).toMatch(/^[^}]*font-style: normal !important;/)
  })

  it('the invoice page and the document viewer write dir next to lang', () => {
    expect(read('document-service/src/tenant/public.tsx')).toMatch(/localeDir\(lang\) === 'rtl' \? ' dir="rtl"'/)
    expect(read('document-service/src/server.ts')).toContain('dir="${localeDir(text.locale)}"')
  })
})
