import { describe, it, expect } from 'vitest'
import { addressCountry, countryLine, localityLine } from '@/lib/site/address-lines'

describe('checkout address lines', () => {
  it('orders city, region and postcode the way the country writes them', () => {
    expect(localityLine({ city: 'Berlin', postal_code: '10115', country_code: 'DE' })).toBe('10115 Berlin')
    expect(localityLine({ city: 'Austin', state: 'Texas', postal_code: '78701', country: 'United States' })).toBe('Austin, Texas 78701')
    expect(localityLine({ city: 'London', postal_code: 'SW1A 1AA', country_code: 'GB' })).toBe('London SW1A 1AA')
  })

  it('leaves out what the address does not have', () => {
    expect(localityLine({ city: 'Austin', state: '', postal_code: '78701', country_code: 'US' })).toBe('Austin 78701')
  })

  it('reads the country from its code, else its name, else India', () => {
    expect(addressCountry({ country_code: 'de' })).toBe('DE')
    expect(addressCountry({ country: 'Germany' })).toBe('DE')
    expect(addressCountry({})).toBe('IN')
    expect(countryLine({ country_code: 'DE' })).toBe('Germany')
  })
})
