import { describe, it, expect } from 'vitest'
import {
  LOCALES, LOCALE_INFO, asLocale, intlTag, isLocale, isOffered, localeDir, localeStatus, matchLocale, negotiateLocale, offeredLocales,
  parseAcceptLanguage, type Locale, type LocaleStatus,
} from '../src'

// Sets one language's readiness for the length of a check: the table is the one source every helper reads.
function withStatus(code: Locale, status: LocaleStatus, check: () => void) {
  const info = LOCALE_INFO[code] as { status: LocaleStatus }
  const was = info.status
  info.status = status
  try {
    check()
  } finally {
    info.status = was
  }
}

describe('locales', () => {
  it('knows its own codes and falls back for the rest', () => {
    expect(LOCALES).toContain('ta')
    expect(isLocale('hi')).toBe(true)
    expect(isLocale('xx')).toBe(false)
    expect(isLocale('constructor')).toBe(false)
    expect(asLocale('gu')).toBe('gu')
    expect(asLocale(null)).toBe('en')
    expect(asLocale('xx', 'hi')).toBe('hi')
  })

  it('gives a direction and an Intl tag with Latin digits', () => {
    expect(localeDir('ta')).toBe('ltr')
    expect(intlTag('en')).toBe('en-IN')
    expect(intlTag('mr')).toBe('mr-IN-u-nu-latn')
  })
})

describe('negotiation', () => {
  it('matches a regional or upper-case tag, within what is enabled', () => {
    expect(matchLocale('hi-IN')).toBe('hi')
    expect(matchLocale('TA_in')).toBe('ta')
    expect(matchLocale('fr-CA')).toBe('fr')
    expect(matchLocale('fr', ['en', 'hi'])).toBeNull()
    expect(matchLocale('ja')).toBeNull()
    expect(matchLocale('ta', ['en', 'hi'])).toBeNull()
    expect(matchLocale('')).toBeNull()
  })

  it('orders Accept-Language by quality and drops refused tags', () => {
    expect(parseAcceptLanguage('en;q=0.5, ta-IN, *, hi;q=0.9, bn;q=0')).toEqual(['ta-IN', 'hi', 'en'])
    expect(parseAcceptLanguage(null)).toEqual([])
  })

  it('takes the saved preference, then the cookie, then the browser, then the store', () => {
    const all = { user: 'ta', cookie: 'hi', acceptLanguage: 'bn', store: 'gu' }
    expect(negotiateLocale(all)).toBe('ta')
    expect(negotiateLocale({ ...all, user: null })).toBe('hi')
    expect(negotiateLocale({ ...all, user: null, cookie: 'nope' })).toBe('bn')
    expect(negotiateLocale({ store: 'gu', acceptLanguage: 'fr' })).toBe('gu')
    expect(negotiateLocale({})).toBe('en')
  })

  it('never picks a language that is not on offer', () => {
    expect(negotiateLocale({ user: 'ta', acceptLanguage: 'hi', enabled: ['en', 'hi'] })).toBe('hi')
    expect(negotiateLocale({ cookie: 'ta', enabled: ['kn'] })).toBe('kn')
  })
})

describe('readiness', () => {
  it('offers India\'s languages live and the six from abroad as beta', () => {
    const india = LOCALES.filter(code => /-IN(?:-|$)/.test(LOCALE_INFO[code].intl))
    expect(india.map(localeStatus)).toEqual(india.map(() => 'live'))
    expect(LOCALES.filter(code => !india.includes(code)).map(localeStatus)).toEqual(['beta', 'beta', 'beta', 'beta', 'beta', 'beta'])
    expect(offeredLocales()).toEqual(india)
    expect(offeredLocales({ beta: true })).toEqual(LOCALES)
    expect(isOffered('ta')).toBe(true)
    expect(isOffered('xx', { beta: true })).toBe(false)
    expect(localeStatus('xx')).toBeNull()
  })

  it('drops a hidden language from every list and from negotiation', () => {
    withStatus('ta', 'hidden', () => {
      expect(offeredLocales({ beta: true })).not.toContain('ta')
      expect(isOffered('ta', { beta: true })).toBe(false)
      expect(matchLocale('ta-IN')).toBeNull()
      expect(matchLocale('ta', ['en', 'ta'])).toBeNull()
      expect(negotiateLocale({ user: 'ta', cookie: 'ta', acceptLanguage: 'ta', store: 'ta' })).toBe('en')
      expect(negotiateLocale({ user: 'ta', acceptLanguage: 'ta-IN, hi;q=0.5', enabled: ['en', 'ta', 'hi'] })).toBe('hi')
      // Still a supported code: its catalogs stay where they are.
      expect(isLocale('ta')).toBe(true)
    })
  })

  it('offers a beta language only where the store enabled it', () => {
    withStatus('ta', 'beta', () => {
      expect(offeredLocales()).not.toContain('ta')
      expect(offeredLocales({ beta: true })).toContain('ta')
      expect(negotiateLocale({ user: 'ta', acceptLanguage: 'hi' })).toBe('hi')
      expect(negotiateLocale({ acceptLanguage: 'ta, bn;q=0.5' })).toBe('bn')
      expect(negotiateLocale({ user: 'ta', enabled: ['en', 'ta'] })).toBe('ta')
      expect(negotiateLocale({ acceptLanguage: 'ta-IN', enabled: ['en', 'ta'] })).toBe('ta')
      // The tag alone still reads: the store's own list decides next.
      expect(matchLocale('ta')).toBe('ta')
    })
    expect(localeStatus('ta')).toBe('live')
  })
})
