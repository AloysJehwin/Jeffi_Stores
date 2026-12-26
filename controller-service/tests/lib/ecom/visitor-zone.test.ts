import { describe, it, expect } from 'vitest'
import { COUNTRIES } from '@jeffi/i18n'
import { CONSENT_ZONES, consentCountry, isAbroadZone, isConsentZone } from '@controller/lib/ecom/visitor-zone'
import { ECOM_CONSENT_REGIONS } from '@/lib/analytics/google-tag'

describe('isAbroadZone', () => {
  it("reads India's zone, its old name and anything unknown as India", () => {
    for (const z of ['Asia/Kolkata', 'Asia/Calcutta', '', 'UTC', 'GMT', 'Etc/GMT-5', 'Japan', 'toString', null, undefined]) {
      expect(isAbroadZone(z)).toBe(false)
    }
  })

  it('reads the zone of any other place as abroad', () => {
    for (const z of ['Europe/Berlin', 'America/Detroit', 'Asia/Dubai', 'Asia/Kathmandu', 'Australia/Sydney', 'US/Eastern', 'Eire']) {
      expect(isAbroadZone(z)).toBe(true)
    }
  })
})

describe('consent zones', () => {
  it('covers the EEA, the UK, Switzerland and Brazil, and nowhere else', () => {
    expect(consentCountry('Europe/Berlin')).toBe('DE')
    expect(consentCountry('Europe/London')).toBe('GB')
    expect(consentCountry('Europe/Zurich')).toBe('CH')
    expect(consentCountry('America/Fortaleza')).toBe('BR')
    expect(consentCountry('Atlantic/Reykjavik')).toBe('IS')
    expect(consentCountry('Atlantic/Canary')).toBe('ES')
    expect(consentCountry('Indian/Reunion')).toBe('RE')
    for (const z of ['Europe/Istanbul', 'Europe/Kiev', 'Atlantic/Faroe', 'America/New_York', 'Asia/Kolkata', 'constructor', '']) {
      expect(isConsentZone(z)).toBe(false)
    }
  })

  it("names the same countries as Google's regional default, every EU member among them", () => {
    expect(new Set(CONSENT_ZONES.values())).toEqual(new Set(ECOM_CONSENT_REGIONS))
    for (const c of Object.values(COUNTRIES).filter(c => c.eu)) expect(ECOM_CONSENT_REGIONS).toContain(c.code)
  })

  it('knows every zone the country table gives those countries, and each one reads as abroad', () => {
    for (const code of ECOM_CONSENT_REGIONS) for (const z of COUNTRIES[code].timeZones) expect(consentCountry(z)).toBe(code)
    for (const z of CONSENT_ZONES.keys()) expect(isAbroadZone(z)).toBe(true)
  })
})
