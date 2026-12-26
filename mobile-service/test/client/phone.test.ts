import { describe, expect, it } from 'vitest'
import {
  dropTrunkPrefix, fitsCountry, formPhone, indianMobileDigits, isValidPhone, phoneCountry, phoneLooksValid, splitPhone, toE164, typedNational,
} from '../../client/src/lib/phone'

// The app's copy of store-core's phone rules: the same answers as the web.
describe('toE164 in an Indian store', () => {
  it('keeps the 10 digits every Indian form sends', () => {
    expect(toE164('9876543210', 'IN')).toBe('+919876543210')
    expect(toE164('98765 43210', 'IN')).toBe('+919876543210')
    expect(toE164('919876543210', 'IN')).toBe('+919876543210')
    expect(toE164('+91 98765-43210', 'IN')).toBe('+919876543210')
    expect(toE164('0919876543210', 'IN')).toBe('+919876543210')
  })
  it('refuses what is not a number', () => {
    expect(toE164('12345', 'IN')).toBeNull()
    expect(toE164('09876543210', 'IN')).toBeNull()
    expect(toE164('', 'IN')).toBeNull()
    expect(toE164(null, 'IN')).toBeNull()
  })
  it('reads an empty or unknown country as India', () => {
    expect(toE164('9876543210', '')).toBe('+919876543210')
    expect(toE164('9876543210', 'XX')).toBe('+919876543210')
  })
})

describe('indianMobileDigits', () => {
  it('keeps the ten digits of a pasted number, as the web does', () => {
    for (const pasted of ['90000 00021', '+91 90000 00021', '0091 90000 00021', '091 90000 00021', '090000 00021']) {
      expect(indianMobileDigits(pasted)).toBe('9000000021')
    }
    expect(indianMobileDigits('90000000215')).toBe('9000000021')
    expect(indianMobileDigits('91234567890')).toBe('9123456789')
  })
})

describe('toE164 abroad', () => {
  it('takes international numbers by their calling code', () => {
    expect(toE164('+49 1512 3456789', 'DE')).toBe('+4915123456789')
    expect(toE164('0049 1512 3456789', 'DE')).toBe('+4915123456789')
    expect(toE164('+91 98765 43210', 'DE')).toBe('+919876543210')
    expect(toE164('+999 1234 5678', 'DE')).toBeNull()
    expect(toE164('+49 123', 'DE')).toBeNull()
  })
  it('reads a national number in the store country without its trunk prefix', () => {
    expect(toE164('01512 3456789', 'DE')).toBe('+4915123456789')
    expect(toE164('1512 3456789', 'DE')).toBe('+4915123456789')
    expect(toE164('07911 123456', 'GB')).toBe('+447911123456')
    expect(toE164('+44 (0)7911 123456', 'GB')).toBe('+447911123456')
    expect(toE164('06 1234 5678', 'IT')).toBe('+390612345678')
    expect(toE164('(415) 555-0123', 'US')).toBe('+14155550123')
    expect(toE164('06 20 123 4567', 'HU')).toBe('+36201234567')
  })
  it('refuses text', () => {
    expect(toE164('abc', 'DE')).toBeNull()
    expect(toE164('   ', 'DE')).toBeNull()
  })
})

describe('dropTrunkPrefix', () => {
  it('drops the prefix each country dials at home', () => {
    expect(dropTrunkPrefix('01512', 'DE')).toBe('1512')
    expect(dropTrunkPrefix('0612345678', 'IT')).toBe('0612345678')
    expect(dropTrunkPrefix('0620123', 'HU')).toBe('20123')
    expect(dropTrunkPrefix('14155550123', 'US')).toBe('4155550123')
    expect(dropTrunkPrefix('4155550123', 'US')).toBe('4155550123')
  })
})

describe('splitPhone and phoneCountry', () => {
  it('finds the country of a + number and keeps the fallback for a shared code', () => {
    expect(splitPhone('+4915123456789', 'IN')).toMatchObject({ country: { iso: 'DE' }, national: '15123456789' })
    expect(splitPhone('+14155550123', 'CA')).toMatchObject({ country: { iso: 'CA' }, national: '4155550123' })
    expect(splitPhone('+14155550123', 'DE')).toMatchObject({ country: { iso: 'US' }, national: '4155550123' })
  })
  it('reads a number without + as national to the fallback', () => {
    expect(splitPhone('98765 43210')).toMatchObject({ country: { iso: 'IN' }, national: '9876543210' })
  })
  it('reads an unknown country as India', () => {
    expect(phoneCountry('de').iso).toBe('DE')
    expect(phoneCountry('XX').iso).toBe('IN')
    expect(phoneCountry(null).iso).toBe('IN')
  })
})

describe('isValidPhone and fitsCountry', () => {
  it('wants a length the country uses, where one is known', () => {
    expect(isValidPhone('+4915123456789')).toBe(true)
    expect(isValidPhone('+491512345')).toBe(false)
    expect(isValidPhone('+919876543210')).toBe(true)
    expect(isValidPhone('+91987654321')).toBe(false)
    expect(isValidPhone('4915123456789')).toBe(false)
    expect(isValidPhone('+43664123456')).toBe(true)
  })
  it('checks a national number against its country', () => {
    expect(fitsCountry(phoneCountry('DE'), '15123456789')).toBe(true)
    expect(fitsCountry(phoneCountry('DE'), '123')).toBe(false)
    expect(fitsCountry(phoneCountry('AT'), '664123456')).toBe(true)
    expect(fitsCountry(phoneCountry('AT'), '12345')).toBe(false)
  })
})

describe('typedNational', () => {
  it('takes off the calling code and one trunk prefix', () => {
    const de = phoneCountry('DE')
    expect(typedNational('+49 1512 3456789', de)).toBe('15123456789')
    expect(typedNational('0049 1512 3456789', de)).toBe('15123456789')
    expect(typedNational('01512 3456789', de)).toBe('15123456789')
  })
  it('keeps an Indian number as typed and strips a pasted 91', () => {
    const india = phoneCountry('IN')
    expect(typedNational('98765 43210', india)).toBe('9876543210')
    expect(typedNational('919876543210', india)).toBe('9876543210')
  })
})

describe('the forms around a number', () => {
  it('checks 10 digits in India and a whole number elsewhere', () => {
    expect(phoneLooksValid('9876543210', 'IN')).toBe(true)
    expect(phoneLooksValid('987654321', 'IN')).toBe(false)
    expect(phoneLooksValid('01512 3456789', 'DE')).toBe(true)
    expect(phoneLooksValid('12', 'DE')).toBe(false)
  })
  it('holds an Indian number without +91 and any other as saved', () => {
    expect(formPhone('+919876543210', 'IN')).toBe('9876543210')
    expect(formPhone('9876543210', 'IN')).toBe('9876543210')
    expect(formPhone(null, 'IN')).toBe('')
    expect(formPhone('+4915123456789', 'DE')).toBe('+4915123456789')
  })
})
