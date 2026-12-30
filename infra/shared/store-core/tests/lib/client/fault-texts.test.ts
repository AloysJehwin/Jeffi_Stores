import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { LOCALE_COOKIE, LOCALES } from '@jeffi/i18n'
import enCommon from '../../../../i18n/messages/en/common.json'
import taCommon from '../../../../i18n/messages/ta/common.json'

// The words of the page drawn when the root layout itself failed: those the page had, else the person's language
// loaded on demand, else English.

async function load() {
  vi.resetModules()
  return import('@/lib/client/fault-texts')
}

const languages = (list: string[]) => Object.defineProperty(navigator, 'languages', { configurable: true, value: list })

beforeEach(() => {
  document.cookie = `${LOCALE_COOKIE}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
  languages(['en-US'])
})
afterEach(() => {
  delete (navigator as { languages?: unknown }).languages
})

describe('faultLocale', () => {
  it("is the page's language when the page kept its texts", async () => {
    const { faultLocale, rememberFaultTexts, keptFaultTexts } = await load()
    rememberFaultTexts('ml', { title: 'x' })
    expect(faultLocale()).toBe('ml')
    expect(keptFaultTexts()).toEqual({ locale: 'ml', texts: { title: 'x' } })
  })

  it('else the language chosen in this browser', async () => {
    document.cookie = `${LOCALE_COOKIE}=ta; path=/`
    expect((await load()).faultLocale()).toBe('ta')
  })

  it("else the browser's own, else English", async () => {
    languages(['xx-YY', 'de-DE', 'en'])
    expect((await load()).faultLocale()).toBe('de')
    languages(['xx-YY'])
    expect((await load()).faultLocale()).toBe('en')
  })
})

describe('loadFaultTexts', () => {
  it("loads one language's words", async () => {
    const { loadFaultTexts } = await load()
    expect(await loadFaultTexts('ta')).toEqual(taCommon.fault)
    expect((await loadFaultTexts('en'))?.title).toBe(enCommon.fault.title)
  })

  it('gives the kept texts without loading, and nothing for a language we do not have', async () => {
    const { loadFaultTexts, rememberFaultTexts } = await load()
    rememberFaultTexts('hi', { title: 'kept' })
    expect(await loadFaultTexts('hi')).toEqual({ title: 'kept' })
    expect(await loadFaultTexts('../../secrets')).toBeNull()
  })
})

describe('fill', () => {
  it('fills placeholders and leaves unknown ones', async () => {
    const { fill } = await load()
    expect(fill('Reference {ref} for {who}', { ref: 'C-1' })).toBe('Reference C-1 for {who}')
    expect(fill(undefined)).toBe('')
  })
})

describe('the texts in every language', () => {
  it('have the same keys as English', async () => {
    const { loadFaultTexts } = await load()
    const keys = Object.keys(enCommon.fault).sort()
    expect(LOCALES.length).toBe(15)
    for (const locale of LOCALES) expect(Object.keys((await loadFaultTexts(locale)) ?? {}).sort(), locale).toEqual(keys)
  })
})

describe('FAULT_EN', () => {
  it("is the English file's words, for when no file can be loaded", async () => {
    const { FAULT_EN } = await load()
    expect(FAULT_EN).toEqual(enCommon.fault)
  })
})
