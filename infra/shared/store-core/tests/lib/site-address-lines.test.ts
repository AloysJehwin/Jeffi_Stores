import { describe, it, expect, vi } from 'vitest'
import { addressCountry, addressInOneLine, countryLine, localityLine, townLine, withLocality } from '@/lib/site/address-lines'

describe('checkout address lines', () => {
  it('orders city, region and postcode the way the country writes them', () => {
    expect(localityLine({ city: 'Berlin', postal_code: '10115', country_code: 'DE' })).toBe('10115 Berlin')
    expect(localityLine({ city: 'Austin', state: 'Texas', postal_code: '78701', country: 'United States' })).toBe('Austin, Texas 78701')
    expect(localityLine({ city: 'London', postal_code: 'SW1A 1AA', country_code: 'GB' })).toBe('London SW1A 1AA')
  })

  it('leaves out what the address does not have', () => {
    expect(localityLine({ city: 'Austin', state: '', postal_code: '78701', country_code: 'US' })).toBe('Austin 78701')
  })

  it("writes the town's line of a staff card: India as before, other countries their own way", () => {
    expect(townLine({ city: 'Pune', state: 'Maharashtra', postal_code: '411001', country: 'India' })).toBe('Pune, Maharashtra 411001')
    expect(townLine({ city: 'Hamburg', state: '', postal_code: '20095' }, 'DE')).toBe('20095 Hamburg')
    expect(townLine({ city: 'Paris', postal_code: '75001', country: 'France' }, 'DE')).toBe('75001 Paris')
  })

  it('writes a whole address on one line, and names the country when it is not the store\'s', () => {
    expect(addressInOneLine({ line1: 'Musterweg 3', line2: null, city: 'Hamburg', postal_code: '20095' }, 'DE')).toBe('Musterweg 3, 20095 Hamburg')
    expect(addressInOneLine({ line1: '10 Rue X', line2: 'Bât. B', city: 'Paris', postal_code: '75001', country: 'France', country_code: 'FR' }, 'DE')).toBe('10 Rue X, Bât. B, 75001 Paris, France')
    expect(addressInOneLine({ line1: '1 Main St', city: 'Austin', state: 'Texas', postal_code: '78701', country: 'United States' }, 'DE')).toBe('1 Main St, Austin, Texas 78701, United States')
  })

  it('reads the country from its code, else its name, else India', () => {
    expect(addressCountry({ country_code: 'de' })).toBe('DE')
    expect(addressCountry({ country: 'Germany' })).toBe('DE')
    expect(addressCountry({})).toBe('IN')
    expect(countryLine({ country_code: 'DE' }, 'en')).toBe('Germany')
    expect(countryLine({}, 'en')).toBe('India')
    expect(countryLine({}, 'en', 'DE')).toBe('Germany')
  })

  it("names the country in the reader's language, and keeps the address's own text in English", () => {
    const berlin = { city: 'Berlin', postal_code: '10115', country: 'Germany', country_code: 'DE' }
    expect([countryLine(berlin, 'de'), countryLine(berlin, 'fr'), countryLine(berlin, 'hi')]).toEqual(['Deutschland', 'Allemagne', 'जर्मनी'])
    expect(countryLine(berlin, 'en')).toBe('Germany')
    expect(countryLine({ country: 'UK' }, 'en')).toBe('UK')
    expect(countryLine({ country: 'UK' }, 'de')).toBe('Vereinigtes Königreich')
    const paris = { line1: '10 Rue X', city: 'Paris', postal_code: '75001', country: 'France', country_code: 'FR' }
    expect(addressInOneLine(paris, 'DE', 'de')).toBe('10 Rue X, 75001 Paris, Frankreich')
    expect(addressInOneLine(berlin, 'DE', 'de')).toBe('10115 Berlin')
  })

  it('stays in English in a browser that knows no names', () => {
    const names = vi.spyOn(Intl, 'DisplayNames').mockImplementation(function () {
      throw new Error('no names')
    } as never)
    expect(countryLine({ country_code: 'DE' }, 'de')).toBe('Germany')
    names.mockRestore()
  })
})

describe('withLocality', () => {
  const berlin = { city: 'Berlin', postal_code: '10115', country_code: 'DE' }

  it('leaves a line that names its town and postcode alone', () => {
    expect(withLocality('Hauptstrasse 1, 10115 Berlin, Germany', berlin)).toBe('Hauptstrasse 1, 10115 Berlin, Germany')
  })

  it("adds what the line lacks, in the country's order", () => {
    expect(withLocality('Hauptstrasse 1', berlin)).toBe('Hauptstrasse 1, 10115 Berlin')
    expect(withLocality('Berliner Allee 5', berlin)).toBe('Berliner Allee 5, 10115 Berlin')
    expect(withLocality('500 Main St, Austin', { city: 'Austin', state: 'Texas', postal_code: '78701', country_code: 'US' })).toBe('500 Main St, Austin, Texas 78701')
    expect(withLocality('', berlin)).toBe('10115 Berlin')
  })
})
