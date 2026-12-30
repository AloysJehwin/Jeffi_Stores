import { describe, it, expect } from 'vitest'
import {
  addressCountryCode,
  addressFormat,
  countryCodeFor,
  countryNameFor,
  isCountryCode,
  postcodeLabel,
  postcodeMatches,
  regionFromPlace,
  regionOf,
  streetLine,
} from '@/lib/shared/address-formats'

describe('addressFormat', () => {
  it('lists India by fields only: the PIN rule and states live elsewhere', () => {
    const f = addressFormat('IN')
    expect(f).toMatchObject({ country: 'IN', fields: ['line1', 'line2', 'city', 'region', 'postcode'], required: ['line1', 'city', 'region', 'postcode'], regionLabel: 'state' })
    expect(f.regions).toBeUndefined()
    expect(f.postcode).toBeUndefined()
  })

  it('reads codes in any case and English names', () => {
    expect(addressFormat('de').country).toBe('DE')
    expect(addressFormat('Germany').country).toBe('DE')
    expect(addressFormat(' India ').country).toBe('IN')
  })

  it('has its own row for about forty countries', () => {
    const listed = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'GB', 'CH', 'NO', 'US', 'CA', 'AU', 'NZ', 'AE', 'SA', 'QA', 'KW', 'BH', 'OM', 'SG', 'MY', 'HK', 'JP', 'ZA', 'KE', 'NG', 'LK', 'IN']
    for (const code of listed) {
      const f = addressFormat(code)
      expect(f.country).toBe(code)
      expect(f.fields).toContain('line1')
      expect(f.required).toContain('line1')
      for (const field of f.required) expect(f.fields).toContain(field)
      if (f.postcode?.example) expect(postcodeMatches(f, f.postcode.example)).toBe(true)
    }
  })

  it('gives other countries the generic format', () => {
    const br = addressFormat('BR')
    expect(br).toMatchObject({ country: 'BR', required: ['line1', 'city'], regionLabel: 'region' })
    expect(postcodeMatches(br, '01310-100')).toBe(true)
    expect(postcodeMatches(br, '!!')).toBe(false)
    expect(addressFormat('Atlantis').country).toBe('')
  })
})

describe('per-country rules', () => {
  it('Germany: five-digit postcode, no region', () => {
    const de = addressFormat('DE')
    expect(de.fields).toEqual(['line1', 'line2', 'postcode', 'city'])
    expect(de.required).toEqual(['line1', 'postcode', 'city'])
    expect(postcodeMatches(de, '10115')).toBe(true)
    expect(postcodeMatches(de, '1011')).toBe(false)
    expect(postcodeMatches(de, 'ABCDE')).toBe(false)
  })

  it('United States: ZIP or ZIP+4 and a state from the list', () => {
    const us = addressFormat('US')
    expect(us.required).toEqual(['line1', 'city', 'region', 'postcode'])
    expect(postcodeMatches(us, '94103')).toBe(true)
    expect(postcodeMatches(us, '94103-1234')).toBe(true)
    expect(postcodeMatches(us, '9410')).toBe(false)
    expect(regionOf(us, 'ca')).toEqual({ code: 'CA', name: 'California' })
    expect(regionOf(us, 'new york')?.code).toBe('NY')
    expect(regionOf(us, 'Calif')).toBeNull()
  })

  it('United Kingdom: postcode in any case or spacing, no region field', () => {
    const gb = addressFormat('GB')
    expect(gb.fields).not.toContain('region')
    expect(postcodeMatches(gb, 'SW1A 1AA')).toBe(true)
    expect(postcodeMatches(gb, ' sw1a1aa ')).toBe(true)
    expect(postcodeMatches(gb, 'GIR 0AA')).toBe(true)
    expect(postcodeMatches(gb, '12345')).toBe(false)
  })

  it('UAE: no postcode, an emirate is required', () => {
    const ae = addressFormat('AE')
    expect(ae.fields).not.toContain('postcode')
    expect(ae.postcode).toBeUndefined()
    expect(ae.regionLabel).toBe('emirate')
    expect(ae.required).toContain('region')
    expect(ae.regions).toHaveLength(7)
    expect(regionOf(ae, 'dubai')?.code).toBe('DU')
  })

  it('Canada, the Netherlands and Japan', () => {
    expect(postcodeMatches(addressFormat('CA'), 'k1a0b1')).toBe(true)
    expect(postcodeMatches(addressFormat('CA'), 'D1A 0B1')).toBe(false)
    expect(regionOf(addressFormat('CA'), 'Québec')?.code).toBe('QC')
    expect(postcodeMatches(addressFormat('NL'), '1012ab')).toBe(true)
    expect(postcodeMatches(addressFormat('NL'), '0123 AB')).toBe(false)
    expect(postcodeMatches(addressFormat('JP'), '1000001')).toBe(true)
    expect(addressFormat('JP').regions).toHaveLength(47)
  })

  it('Singapore has no city field', () => {
    expect(addressFormat('SG').fields).toEqual(['line1', 'line2', 'postcode'])
  })
})

describe('country codes', () => {
  it('countryCodeFor reads codes, names and common aliases', () => {
    expect(countryCodeFor('de')).toBe('DE')
    expect(countryCodeFor('Germany')).toBe('DE')
    expect(countryCodeFor('united arab emirates')).toBe('AE')
    expect(countryCodeFor('UK')).toBe('GB')
    expect(countryCodeFor('usa')).toBe('US')
    expect(countryCodeFor('XX')).toBeNull()
    expect(countryCodeFor('')).toBeNull()
    expect(countryCodeFor(undefined)).toBeNull()
  })

  it('isCountryCode takes two-letter ISO codes only', () => {
    expect(isCountryCode('DE')).toBe(true)
    expect(isCountryCode('de')).toBe(true)
    expect(isCountryCode('Germany')).toBe(false)
    expect(isCountryCode('UK')).toBe(false)
    expect(isCountryCode('XX')).toBe(false)
    expect(isCountryCode(49)).toBe(false)
  })

  it('addressCountryCode prefers country_code, then the country text, then IN', () => {
    expect(addressCountryCode({ country_code: 'de', country: 'India' })).toBe('DE')
    expect(addressCountryCode({ country_code: 'XX', country: 'Germany' })).toBe('DE')
    expect(addressCountryCode({ country: 'India' })).toBe('IN')
    expect(addressCountryCode({ country: 'Narnia' })).toBe('IN')
    expect(addressCountryCode({})).toBe('IN')
    expect(addressCountryCode(null)).toBe('IN')
    expect(addressCountryCode({}, 'DE')).toBe('DE')
  })

  it('countryNameFor keeps the caller text when it names the same country', () => {
    expect(countryNameFor('DE')).toBe('Germany')
    expect(countryNameFor('DE', 'germany')).toBe('germany')
    expect(countryNameFor('DE', 'India')).toBe('Germany')
    expect(countryNameFor('IN', 'India')).toBe('India')
    expect(countryNameFor('IN', undefined)).toBe('India')
  })
})

describe('form and place lookup helpers', () => {
  it('postcodeLabel picks the local word', () => {
    expect(postcodeLabel('US')).toBe('zip')
    expect(postcodeLabel('IE')).toBe('eircode')
    expect(postcodeLabel('GB')).toBe('postcode')
    expect(postcodeLabel('DE')).toBe('postal')
  })

  it('streetLine puts the house number where the country does', () => {
    expect(streetLine('DE', '5', 'Hauptstraße')).toBe('Hauptstraße 5')
    expect(streetLine('US', '1600', 'Amphitheatre Pkwy')).toBe('1600 Amphitheatre Pkwy')
    expect(streetLine('GB', '', 'Downing Street')).toBe('Downing Street')
  })

  it('regionFromPlace maps to the listed name, or the text where there is no list', () => {
    expect(regionFromPlace(addressFormat('US'), 'CA', 'California')).toBe('California')
    expect(regionFromPlace(addressFormat('AE'), 'Dubai', 'Dubai')).toBe('Dubai')
    expect(regionFromPlace(addressFormat('ES'), 'M', 'Madrid')).toBe('Madrid')
    expect(regionFromPlace(addressFormat('GB'), 'England', 'England')).toBe('')
  })
})
