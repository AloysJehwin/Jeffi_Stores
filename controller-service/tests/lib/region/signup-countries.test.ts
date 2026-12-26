import { describe, it, expect } from 'vitest'
import { SUPPORTED_STORE_CURRENCIES, countryInfo } from '@jeffi/i18n'
import {
  HOME_COUNTRY,
  SIGNUP_ALLOWLIST,
  SIGNUP_BLOCKLIST,
  draftRegion,
  signupAccess,
  signupCountryCodes,
  signupCurrency,
  signupTimeZone,
  signupTimeZones,
  foreignNumber,
} from '@controller/lib/region/signup-countries'
import { SignupRegionSchema } from '@controller/lib/catalog/onboard-schema'

describe('signupAccess', () => {
  it('keeps the home country open whatever the switch says', () => {
    expect(signupAccess(HOME_COUNTRY, false)).toBe('open')
    expect(signupAccess(HOME_COUNTRY, true)).toBe('open')
  })

  it('puts a pilot country on the waitlist until the switch is on', () => {
    expect(signupAccess('de', false)).toBe('waitlist')
    expect(signupAccess('DE', true)).toBe('open')
  })

  it('keeps a country outside the pilot on the waitlist even when the switch is on', () => {
    const outside = signupCountryCodes().filter(c => !SIGNUP_ALLOWLIST.includes(c))
    for (const c of outside) expect(signupAccess(c, true)).toBe('waitlist')
  })

  it('blocks sanctioned and unknown countries', () => {
    for (const c of SIGNUP_BLOCKLIST) expect(signupAccess(c, true)).toBe('blocked')
    expect(signupAccess('ZZ', true)).toBe('blocked')
    expect(signupAccess(null, true)).toBe('blocked')
  })
})

describe('the picker and its defaults', () => {
  it('offers neither the home country (listed first by the wizard) nor a blocked one', () => {
    const codes = signupCountryCodes()
    expect(codes).not.toContain(HOME_COUNTRY)
    for (const c of SIGNUP_BLOCKLIST) expect(codes).not.toContain(c)
    expect(codes).toContain('DE')
  })

  it("starts with the country's own currency when the platform sells in it", () => {
    expect(signupCurrency(HOME_COUNTRY)).toBe(countryInfo(HOME_COUNTRY)!.currency)
    expect(signupCurrency('ZZ')).toBeNull()
  })

  it("takes the visitor's zone when the country has it, else the country's first", () => {
    const zones = signupTimeZones('US')
    expect(zones.length).toBeGreaterThan(1)
    const last = zones[zones.length - 1]
    expect(signupTimeZone('US', last)).toBe(last)
    expect(signupTimeZone('US', 'Asia/Tokyo')).toBe(zones[0])
    expect(signupTimeZone('ZZ', null)).toBeNull()
  })
})

describe('draftRegion', () => {
  it('keeps a known country with its picks, and drops anything else', () => {
    expect(draftRegion({ country: ' de ', currency: 'eur', timeZone: 'Europe/Berlin', waitlist: 'yes' })).toEqual({
      country: 'DE',
      currency: 'EUR',
      timeZone: 'Europe/Berlin',
    })
    expect(draftRegion({ country: 'ZZ' })).toBeNull()
    expect(draftRegion('DE')).toBeNull()
  })
})

describe('SignupRegionSchema', () => {
  it("takes a zone only from the country's own list", () => {
    const zone = signupTimeZones('DE')[0]
    expect(SignupRegionSchema.safeParse({ country: 'de', timeZone: zone }).success).toBe(true)
    expect(SignupRegionSchema.safeParse({ country: 'DE', timeZone: 'Asia/Tokyo' }).success).toBe(false)
    expect(SignupRegionSchema.safeParse({ country: 'DE', timeZone: 'Not/AZone' }).success).toBe(false)
  })

  it('refuses another currency for the home country and an unsupported one anywhere', () => {
    const other = SUPPORTED_STORE_CURRENCIES.find(c => c !== countryInfo(HOME_COUNTRY)!.currency)!
    expect(SignupRegionSchema.safeParse({ country: HOME_COUNTRY, currency: other }).success).toBe(false)
    expect(SignupRegionSchema.safeParse({ country: 'DE', currency: other }).success).toBe(true)
    expect(SignupRegionSchema.safeParse({ country: 'DE', currency: 'XXX' }).success).toBe(false)
    expect(SignupRegionSchema.safeParse({ country: 'ZZ' }).success).toBe(false)
  })
})

describe('foreignNumber', () => {
  it('a whole number from Germany is foreign, with + or 00', () => {
    expect(foreignNumber('+49 151 12345678')).toBe(true)
    expect(foreignNumber('0049 151 12345678')).toBe(true)
  })
  it('an Indian number, or digits without a country code, is not', () => {
    expect(foreignNumber('+91 98765 43210')).toBe(false)
    expect(foreignNumber('9876543210')).toBe(false)
    expect(foreignNumber('+49 12')).toBe(false)
    expect(foreignNumber(undefined)).toBe(false)
  })
})
