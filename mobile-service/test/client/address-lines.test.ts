import { describe, expect, it } from 'vitest'
import { addressCountry, countryLine, localityLine } from '../../client/src/lib/addressLines'

describe('localityLine', () => {
  it('writes the town line the way each country does', () => {
    expect(localityLine({ city: 'Berlin', postal_code: '10115' }, 'DE')).toBe('10115 Berlin')
    expect(localityLine({ city: 'Roma', state: 'RM', postal_code: '00184' }, 'IT')).toBe('00184 Roma, RM')
    expect(localityLine({ city: ' Paris ', postal_code: ' 75001 ' }, 'FR')).toBe('75001 Paris')
    expect(localityLine({ city: 'Austin', state: 'TX', postal_code: '78701' }, 'US')).toBe('Austin, TX 78701')
    expect(localityLine({ city: 'London', state: '', postal_code: 'SW1A 1AA' }, 'GB')).toBe('London SW1A 1AA')
    expect(localityLine({ city: '', state: '', postal_code: '' }, 'US')).toBe('')
  })
})

describe('the address country', () => {
  it('takes the code, else the name, else the fallback', () => {
    expect(addressCountry({ country_code: 'de', country: 'India' }, 'IN')).toBe('DE')
    expect(addressCountry({ country: 'Germany' }, 'IN')).toBe('DE')
    expect(addressCountry({ country: 'UK' }, 'DE')).toBe('GB')
    expect(addressCountry({ country: 'Atlantis' }, 'DE')).toBe('DE')
    expect(addressCountry({}, 'FR')).toBe('FR')
  })
  it('names the country in the address text when it says the same', () => {
    expect(countryLine('DE', 'germany')).toBe('germany')
    expect(countryLine('DE', 'France')).toBe('Germany')
    expect(countryLine('DE')).toBe('Germany')
  })
})
