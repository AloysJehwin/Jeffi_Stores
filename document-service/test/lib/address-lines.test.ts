import { describe, it, expect } from 'vitest'
import { countryName, localityLine } from '../../src/lib/address-lines'

describe('localityLine', () => {
  it('writes the town line the way each country does', () => {
    expect(localityLine('DE', 'Berlin', null, '10115')).toBe('10115 Berlin')
    expect(localityLine('IT', 'Roma', 'RM', '00184')).toBe('00184 Roma, RM')
    expect(localityLine('FR', ' Paris ', undefined, ' 75001 ')).toBe('75001 Paris')
    expect(localityLine('US', 'Austin', 'TX', '78701')).toBe('Austin, TX 78701')
    expect(localityLine('GB', 'London', '', 'SW1A 1AA')).toBe('London SW1A 1AA')
    expect(localityLine('SG', 'Singapore', null, '018956')).toBe('Singapore 018956')
    expect(localityLine('AE', 'Dubai', 'Dubai', null)).toBe('Dubai, Dubai')
    expect(localityLine('US', '', 'TX', '78701')).toBe('TX 78701')
    expect(localityLine('US', '', '', '')).toBe('')
  })
})

describe('countryName', () => {
  it('names a known code in English and keeps an unknown one', () => {
    expect(countryName('DE')).toBe('Germany')
    expect(countryName('ZZ')).toBe('ZZ')
  })
})
