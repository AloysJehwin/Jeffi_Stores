import { describe, it, expect } from 'vitest'
import { LOCALES, asLocale, intlTag, isLocale, localeDir, matchLocale, negotiateLocale, parseAcceptLanguage } from '../src'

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
    expect(matchLocale('fr')).toBeNull()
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
