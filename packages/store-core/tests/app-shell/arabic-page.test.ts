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

  it("gives a designed section's texts and the words of its links their own direction and keeps the page's alignment, under any class", () => {
    const css = read('packages/store-core/src/styles/globals.css')
    const at = css.indexOf("[dir='rtl'] [data-code-section]")
    expect(at).toBeGreaterThan(-1)
    const rule = css.slice(css.lastIndexOf('\n', at), css.indexOf('}', at))
    expect(rule.trim()).toMatch(/^:where\(\[dir='rtl'\] \[data-code-section\] :is\(h1, h2, h3, h4, h5, h6, p, li, blockquote, dt, dd, figcaption, a > span, a:not\(:has\(\*\)\)\)\) \{/)
    expect(rule).toContain('unicode-bidi: plaintext;')
    expect(rule).toContain('text-align: match-parent;')
    expect(rule).not.toMatch(/\b(button|th|td)\b/)
  })

  it('the invoice page and the document viewer write dir next to lang', () => {
    expect(read('document-service/src/tenant/public.tsx')).toMatch(/localeDir\(lang\) === 'rtl' \? ' dir="rtl"'/)
    expect(read('document-service/src/server.ts')).toContain('dir="${localeDir(text.locale)}"')
  })
})

// Browsers centre a <th> whose parent has the initial text-align, which `start` is and `left` was not.
describe('a message on a phone', () => {
  it("stands above an open sheet's buttons in the admin, two lines of them or one", () => {
    const css = read('packages/store-core/src/styles/globals.css')
    const phone = css.slice(css.indexOf('/* Full-width toasts, kept above a sticky form footer. */'))
    expect(phone).toMatch(/body:has\(\.admin-shell\):has\(\[role='dialog'\] \.dialog-footer\) \[data-toast\] \{\s*margin-bottom: calc\(7\.5rem/)
    expect(phone).toMatch(/body:has\(\.admin-shell\):has\(\[role='dialog'\] \.dialog-footer > :only-child\) \[data-toast\] \{\s*margin-bottom: calc\(4\.5rem/)
    expect(phone.indexOf('7.5rem')).toBeLessThan(phone.indexOf('@media'))
  })
})

describe('a table whose row says text-start', () => {
  it('keeps its headings over their columns, with a rule any class on a heading beats', () => {
    const css = read('packages/store-core/src/styles/globals.css')
    const rule = css.match(/\n(.*\bth\b.*)\{ text-align: inherit; \}/)?.[1]
    expect(rule?.trim()).toBe(':where(.text-start, .text-left) :is(th, caption)')
  })
})
