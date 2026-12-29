import { describe, it, expect } from 'vitest'
import { DEFAULT_LOCALE, LOCALE_INFO, intlTag, isIndianLocale, localeDir, localeStatus, negotiateLocale, offeredLocales, staffLocaleChoices, storeLocaleChoices } from '../src'

const INDIA = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'mr', 'bn', 'gu']
const ABROAD = ['es', 'pt', 'fr', 'de', 'id', 'ar']

describe('the six languages from abroad', () => {
  it('are beta, with Latin digits; Arabic reads right to left', () => {
    for (const code of ABROAD) {
      expect(localeStatus(code)).toBe('beta')
      expect(new Intl.NumberFormat(intlTag(code)).format(1234567.5)).toMatch(/^[\d.,\s\u00a0\u202f']+$/)
      expect(isIndianLocale(code as keyof typeof LOCALE_INFO)).toBe(false)
    }
    expect(localeDir('ar')).toBe('rtl')
    expect(localeDir('de')).toBe('ltr')
    expect(new Intl.DateTimeFormat(intlTag('ar'), { year: 'numeric', timeZone: 'UTC' }).format(new Date('2026-12-25T00:00:00Z'))).toContain('2026')
  })

  it('are not live, so nothing offers them without a store that chose them', () => {
    expect(offeredLocales()).toEqual(INDIA)
    expect(negotiateLocale({ acceptLanguage: 'de-DE,de;q=0.9' })).toBe(DEFAULT_LOCALE)
    expect(negotiateLocale({ acceptLanguage: 'de-DE,de;q=0.9', enabled: ['en', 'de'] })).toBe('de')
  })
})

describe('storeLocaleChoices', () => {
  it('gives an Indian store, or one with no country, the languages it has today', () => {
    expect(storeLocaleChoices('IN')).toEqual(INDIA)
    expect(storeLocaleChoices(null)).toEqual(INDIA)
    expect(storeLocaleChoices(undefined)).toEqual(INDIA)
  })

  it('gives a store abroad English, its country\'s own languages, then the others from abroad', () => {
    expect(storeLocaleChoices('DE')).toEqual(['en', 'de', 'es', 'pt', 'fr', 'id', 'ar'])
    expect(storeLocaleChoices('br')).toEqual(['en', 'pt', 'es', 'fr', 'de', 'id', 'ar'])
    expect(storeLocaleChoices('CH')).toEqual(['en', 'de', 'fr', 'es', 'pt', 'id', 'ar'])
    expect(storeLocaleChoices('AE')).toEqual(['en', 'ar', 'es', 'pt', 'fr', 'de', 'id'])
    expect(storeLocaleChoices('US')).toEqual(['en', ...ABROAD])
  })

  it('leaves the beta ones out when asked for live languages only', () => {
    expect(storeLocaleChoices('DE', { beta: false })).toEqual(['en'])
  })
})

describe('staffLocaleChoices', () => {
  it("is today's list in an Indian store, or one with no country", () => {
    for (const country of ['IN', 'in', '', null, undefined]) expect(staffLocaleChoices(country)).toEqual(INDIA)
  })

  it("puts the store's choices first abroad and keeps India's languages", () => {
    expect(staffLocaleChoices('DE')).toEqual(['en', 'de', 'es', 'pt', 'fr', 'id', 'ar', ...INDIA.slice(1)])
    expect(staffLocaleChoices('AE').slice(0, 2)).toEqual(['en', 'ar'])
  })
})
