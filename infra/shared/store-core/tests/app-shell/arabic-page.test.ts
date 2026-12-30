import { describe, it, expect, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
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

const ROOT = join(__dirname, '..', '..', '..', '..', '..')
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')

describe('an Arabic page', () => {
  it('gets Noto Sans Arabic, only for Arabic; the Latin languages get no script font', () => {
    expect(scriptFontCss('ar')).toContain("--font-script:'Noto Sans Arabic'")
    expect(scriptFontCss('hi')).toContain("--font-script:'Noto Sans Devanagari'")
    for (const locale of ['en', 'de', 'fr', 'es', 'pt', 'id']) expect(scriptFontCss(locale)).toBeNull()
    const source = read('infra/shared/store-core/src/app-shell/script-fonts.ts')
    expect(source).toMatch(/Noto_Sans_Arabic\(\{ subsets: \['arabic'\], display: 'swap', preload: false/)
  })

  it('turns tracking and italics off, over themes and inline styles', () => {
    const css = read('infra/shared/store-core/src/styles/globals.css')
    const rule = css.slice(css.indexOf(":root[lang='ar'], :root[lang='ar'] *"))
    expect(rule).toMatch(/^[^}]*letter-spacing: normal !important;/)
    expect(rule).toMatch(/^[^}]*font-style: normal !important;/)
  })

  it("gives a designed section's texts and the words of its links their own direction and keeps the page's alignment, under any class", () => {
    const css = read('infra/shared/store-core/src/styles/globals.css')
    const at = css.indexOf("[dir='rtl'] [data-code-section]")
    expect(at).toBeGreaterThan(-1)
    const rule = css.slice(css.lastIndexOf('\n', at), css.indexOf('}', at))
    expect(rule.trim()).toMatch(/^:where\(\[dir='rtl'\] \[data-code-section\] :is\(h1, h2, h3, h4, h5, h6, p, li, blockquote, dt, dd, figcaption, a > span, a:not\(:has\(\*\)\)\):not\(:has\(bdi\)\)\) \{/)
    expect(rule).toContain('unicode-bidi: plaintext;')
    expect(rule).toContain('text-align: match-parent;')
    expect(rule).not.toMatch(/\b(button|th|td)\b/)
  })

  it('the invoice page and the document viewer write dir next to lang', () => {
    expect(read('document-service/src/tenant/public.tsx')).toMatch(/localeDir\(lang\) === 'rtl' \? ' dir="rtl"'/)
    expect(read('document-service/src/server.ts')).toContain('dir="${localeDir(text.locale)}"')
  })
})

describe("a store's own field and card style", () => {
  it('reaches every corner its markup rounds, from either reading direction', () => {
    const css = read('infra/shared/store-core/src/styles/globals.css')
    const rules = new Set([...css.matchAll(/\.(ui-[a-z]+):where\(\.([^)]+?)\)/g)].map(m => `${m[1]} ${m[2].replace(/\\/g, '')}`))
    const files = execFileSync('git', ['ls-files', 'infra/shared/store-core/src/components/**/*.tsx', 'storefront-service/src/**/*.tsx', 'business-service/src/**/*.tsx'], { cwd: ROOT, encoding: 'utf8' })
    const plain = new Set<string>()
    for (const file of files.trim().split('\n'))
      for (const [, cls] of read(file).matchAll(/["'`]([^"'`\n]*\bui-(?:card|input|btn|badge|media|raised|addon)\b[^"'`\n]*)["'`]/g)) {
        const all = cls.split(/\s+/)
        for (const hook of all.filter(c => /^ui-(card|input|btn|badge|media|raised|addon)$/.test(c)))
          for (const corner of all.filter(c => /^rounded(-|$)/.test(c) && !c.includes('var('))) if (!rules.has(`${hook} ${corner}`)) plain.add(`${hook} ${corner}`)
      }
    // A sheet at the bottom edge, the home page's large picture and the round sign of a missing one keep corners of their own.
    expect([...plain].sort()).toEqual(['ui-card rounded-[2rem]', 'ui-raised rounded-full', 'ui-raised rounded-t-2xl'])
  })
})

// Browsers centre a <th> whose parent has the initial text-align, which `start` is and `left` was not.
describe('a message on a phone', () => {
  it("stands above an open sheet's buttons in the admin, two lines of them or one", () => {
    const css = read('infra/shared/store-core/src/styles/globals.css')
    const phone = css.slice(css.indexOf('/* Full-width toasts, kept above a sticky form footer. */'))
    expect(phone).toMatch(/body:has\(\.admin-shell\):has\(\[role='dialog'\] \.dialog-footer\) \[data-toast\] \{\s*margin-bottom: calc\(6\.5rem/)
    expect(phone).toMatch(/body:has\(\.admin-shell\):has\(\[role='dialog'\] \.dialog-footer > :only-child\) \[data-toast\] \{\s*margin-bottom: calc\(4rem/)
    expect(phone.indexOf('6.5rem')).toBeLessThan(phone.indexOf('@media'))
  })
})

describe('a table whose row says text-start', () => {
  it('keeps its headings over their columns, with a rule any class on a heading beats', () => {
    const css = read('infra/shared/store-core/src/styles/globals.css')
    const rule = css.match(/\n(.*\bth\b.*)\{ text-align: inherit; \}/)?.[1]
    expect(rule?.trim()).toBe(':where(.text-start, .text-left) :is(th, caption)')
  })
})
