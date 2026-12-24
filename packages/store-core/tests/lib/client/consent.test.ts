import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  CONSENT_CHANGE_EVENT,
  OPEN_COOKIE_SETTINGS_EVENT,
  consentAllows,
  consentFromCookieHeader,
  openCookieSettings,
  parseConsent,
  readConsent,
  saveConsent,
  serializeConsent,
  toGtagConsent,
} from '@/lib/client/consent'
import { CONSENT_COOKIE } from '@/lib/analytics/google-tag'

describe('consent cookie', () => {
  beforeEach(() => {
    document.cookie = `${CONSENT_COOKIE}=; Max-Age=0; Path=/`
    delete (window as unknown as { gtag?: unknown }).gtag
  })

  it('round-trips each choice', () => {
    for (const c of [
      { analytics: true, ads: true },
      { analytics: true, ads: false },
      { analytics: false, ads: true },
      { analytics: false, ads: false },
    ]) {
      expect(parseConsent(serializeConsent(c))).toEqual(c)
    }
  })

  it('rejects unknown formats', () => {
    for (const bad of [null, '', 'v2.1.1', 'v1.1', 'v1.2.0', 'yes']) expect(parseConsent(bad)).toBeNull()
  })

  it('maps to Consent Mode v2 signals (ads covers storage, user data and personalisation)', () => {
    expect(toGtagConsent({ analytics: false, ads: true })).toEqual({
      analytics_storage: 'denied',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
    })
  })

  it('has no choice until one is saved, then updates gtag', () => {
    const gtag = vi.fn()
    ;(window as unknown as { gtag: unknown }).gtag = gtag
    expect(readConsent()).toBeNull()
    saveConsent({ analytics: true, ads: false })
    expect(readConsent()).toEqual({ analytics: true, ads: false })
    expect(gtag).toHaveBeenCalledWith('consent', 'update', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    })
  })

  it('fires the change event for a new or different choice, not for the same one saved again', () => {
    const fn = vi.fn()
    window.addEventListener(CONSENT_CHANGE_EVENT, fn)
    saveConsent({ analytics: false, ads: false })
    saveConsent({ analytics: false, ads: false })
    saveConsent({ analytics: true, ads: true })
    window.removeEventListener(CONSENT_CHANGE_EVENT, fn)
    expect(fn).toHaveBeenCalledTimes(2)
    expect((fn.mock.calls[1][0] as CustomEvent).detail).toEqual({ analytics: true, ads: true })
  })

  it('says what is allowed now: nothing before a choice', () => {
    expect(consentAllows('analytics')).toBe(false)
    expect(consentAllows('ads')).toBe(false)
    saveConsent({ analytics: true, ads: false })
    expect(consentAllows('analytics')).toBe(true)
    expect(consentAllows('ads')).toBe(false)
    document.cookie = `${CONSENT_COOKIE}=%E0; Path=/`
    expect(consentAllows('analytics')).toBe(false)
  })

  it('reads the choice out of a Cookie header', () => {
    expect(consentFromCookieHeader(`a=1; ${CONSENT_COOKIE}=v1.0.1; b=2`)).toEqual({ analytics: false, ads: true })
    expect(consentFromCookieHeader(`${CONSENT_COOKIE}=v1%2E1%2E0`)).toEqual({ analytics: true, ads: false })
    for (const none of [null, '', 'a=1', `${CONSENT_COOKIE}=v2.1.1`, `${CONSENT_COOKIE}=%E0`]) expect(consentFromCookieHeader(none)).toBeNull()
  })

  it('openCookieSettings dispatches the reopen event', () => {
    const fn = vi.fn()
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, fn)
    openCookieSettings()
    expect(fn).toHaveBeenCalledTimes(1)
    window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, fn)
  })
})
