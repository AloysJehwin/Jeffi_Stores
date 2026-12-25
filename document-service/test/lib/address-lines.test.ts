import { describe, it, expect } from 'vitest'
import { countryName, localityLine, splitAddress } from '../../src/lib/address-lines'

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

describe('splitAddress', () => {
  const cols = (raw: string | null, country: string) => {
    const a = splitAddress(raw, country)
    return [a.addr1, a.addr2, a.city, a.state, a.pincode]
  }

  it("puts a business buyer's one-line address in a document's columns", () => {
    expect(cols('Musterstr. 1, 2. OG, 10115 Berlin, Germany', 'DE')).toEqual(['Musterstr. 1', '2. OG', 'Berlin', '', '10115'])
    expect(cols('Keizersgracht 5, 1015 CJ Amsterdam, Netherlands', 'NL')).toEqual(['Keizersgracht 5', null, 'Amsterdam', '', '1015 CJ'])
    expect(cols('Sveavägen 2, 111 57 Stockholm, Sweden', 'SE')).toEqual(['Sveavägen 2', null, 'Stockholm', '', '111 57'])
    expect(cols('10 High St, London SW1A 2AA, United Kingdom', 'GB')).toEqual(['10 High St', null, 'London', '', 'SW1A 2AA'])
    expect(cols('123 Main St, Suite 4, Austin, Texas 78701, United States', 'US')).toEqual(['123 Main St', 'Suite 4', 'Austin', 'Texas', '78701'])
    expect(cols('Sheikh Zayed Rd, Dubai, United Arab Emirates', 'AE')).toEqual(['Sheikh Zayed Rd', null, 'Dubai', '', null])
  })

  it('keeps everything typed when the line has another shape', () => {
    expect(cols('Musterstr. 1', 'DE')).toEqual(['Musterstr. 1', null, '', '', null])
    expect(cols('Musterstr. 1, Hinterhof, Berlin', 'DE')).toEqual(['Musterstr. 1', 'Hinterhof', 'Berlin', '', null])
    expect(cols(null, 'DE')).toEqual(['', null, '', '', null])
  })
})

describe('countryName', () => {
  it('names a known code in English and keeps an unknown one', () => {
    expect(countryName('DE')).toBe('Germany')
    expect(countryName('ZZ')).toBe('ZZ')
  })
})
