import { describe, it, expect } from 'vitest'
import { COUNTRIES, calendarWeek, countryInfo, countryWords, isSupportedStoreCurrency, isValidTimeZone } from '../src'

const DINARS = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'])
const PILOT = ['US', 'GB', 'CA', 'AU', 'NZ', 'IE', 'DE', 'FR', 'NL', 'ES', 'IT', 'AE', 'SG', 'MY']

describe('countries', () => {
  it('lists every ISO 3166-1 code once, keyed by the upper-case code', () => {
    const codes = Object.keys(COUNTRIES)
    expect(codes).toHaveLength(249)
    expect([...codes].sort()).toEqual(codes)
    for (const code of codes) {
      expect(code).toMatch(/^[A-Z]{2}$/)
      expect(COUNTRIES[code].code).toBe(code)
    }
  })

  it('gives every country a name, a currency, real zones, a calling code and a year start', () => {
    for (const c of Object.values(COUNTRIES)) {
      expect(c.english.length).toBeGreaterThan(1)
      expect(c.currency).toMatch(/^[A-Z]{3}$/)
      expect(isSupportedStoreCurrency(c.currency) || DINARS.has(c.currency), `${c.code} ${c.currency}`).toBe(true)
      expect(c.timeZones.length).toBeGreaterThan(0)
      expect(new Set(c.timeZones).size).toBe(c.timeZones.length)
      for (const tz of c.timeZones) expect(isValidTimeZone(tz), `${c.code} ${tz}`).toBe(true)
      expect(c.callingCode).toMatch(/^[1-9]\d{0,3}$/)
      expect(c.fyStartMonth >= 1 && c.fyStartMonth <= 12 && Number.isInteger(c.fyStartMonth)).toBe(true)
      expect(typeof c.eu).toBe('boolean')
    }
  })

  it('keeps India on its defaults', () => {
    expect(countryInfo('IN')).toEqual({
      code: 'IN', english: 'India', currency: 'INR', timeZones: ['Asia/Kolkata'], callingCode: '91', eu: false, fyStartMonth: 4,
    })
  })

  it('starts the financial year in the usual month', () => {
    expect(COUNTRIES.GB.fyStartMonth).toBe(4)
    expect(COUNTRIES.AU.fyStartMonth).toBe(7)
    for (const code of ['US', 'CA', 'DE', 'FR', 'IE', 'AE', 'SG']) expect(COUNTRIES[code].fyStartMonth).toBe(1)
  })

  it('flags the 27 EU member states and nothing else', () => {
    const eu = Object.values(COUNTRIES).filter(c => c.eu).map(c => c.code)
    expect(eu).toHaveLength(27)
    for (const code of ['DE', 'FR', 'IE', 'NL', 'ES', 'IT', 'BG', 'HR']) expect(eu).toContain(code)
    for (const code of ['GB', 'CH', 'NO', 'IS', 'RE', 'GP', 'AX']) expect(eu).not.toContain(code)
  })

  it('gives the pilot countries a store currency and their usual defaults', () => {
    for (const code of PILOT) expect(isSupportedStoreCurrency(countryInfo(code)!.currency), code).toBe(true)
    expect(COUNTRIES.US).toMatchObject({ currency: 'USD', callingCode: '1', eu: false, fyStartMonth: 1 })
    expect(COUNTRIES.US.timeZones[0]).toBe('America/New_York')
    expect(COUNTRIES.US.timeZones).toEqual(expect.arrayContaining(['America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Pacific/Honolulu']))
    expect(COUNTRIES.GB).toMatchObject({ currency: 'GBP', callingCode: '44', timeZones: ['Europe/London'], eu: false })
    expect(COUNTRIES.DE).toMatchObject({ currency: 'EUR', callingCode: '49', timeZones: ['Europe/Berlin'], eu: true })
    expect(COUNTRIES.AE).toMatchObject({ currency: 'AED', callingCode: '971', timeZones: ['Asia/Dubai'] })
    expect(COUNTRIES.AU.timeZones[0]).toBe('Australia/Sydney')
    expect(COUNTRIES.JP).toMatchObject({ currency: 'JPY', callingCode: '81', timeZones: ['Asia/Tokyo'] })
  })

  it('looks up upper-case codes only', () => {
    expect(countryInfo('DE')?.english).toBe('Germany')
    expect(countryInfo('de')).toBeNull()
    expect(countryInfo('XX')).toBeNull()
    expect(countryInfo('constructor')).toBeNull()
    expect(countryInfo('')).toBeNull()
    expect(countryInfo(null)).toBeNull()
    expect(countryInfo(undefined)).toBeNull()
  })

  it('says what a country is looked for by: its code, its English name and a short name in use', () => {
    expect(countryWords('GB')).toBe('GB United Kingdom UK')
    expect(countryWords('DE')).toBe('DE Germany')
    expect(countryWords('XX')).toBe('XX')
  })

  it("orders the week as a country's calendars do", () => {
    const first = (codes: string[]) => [...new Set(codes.map(c => calendarWeek(c)[0]))]
    expect(calendarWeek('DE')).toEqual([1, 2, 3, 4, 5, 6, 0])
    expect(first(Object.keys(COUNTRIES).filter(c => COUNTRIES[c].eu))).toEqual([1])
    expect(first(['GB', 'CH', 'NO', 'AU', 'NZ', 'CN', 'AE', 'MY', 'NG', 'AR'])).toEqual([1])
    expect(first(['IN', 'US', 'CA', 'BR', 'MX', 'JP', 'SG', 'ID', 'SA', 'ZA'])).toEqual([0])
    expect(first(['EG', 'KW', 'QA', 'IR'])).toEqual([6])
  })

  it("keeps India's week where no country is known, and the same array each time", () => {
    expect(calendarWeek(undefined)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(calendarWeek('')).toBe(calendarWeek('IN'))
    expect(calendarWeek('DE')).toBe(calendarWeek('FR'))
  })

  it('cannot be changed by a caller', () => {
    expect(Object.isFrozen(COUNTRIES)).toBe(true)
    expect(Object.isFrozen(COUNTRIES.US)).toBe(true)
    expect(() => COUNTRIES.US.timeZones.sort()).toThrow(TypeError)
    expect(COUNTRIES.US.timeZones[0]).toBe('America/New_York')
  })
})
