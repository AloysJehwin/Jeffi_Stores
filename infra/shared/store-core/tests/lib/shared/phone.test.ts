import { describe, it, expect } from 'vitest'
import { COUNTRIES } from '@jeffi/i18n'
import { PHONE_COUNTRIES, indianMobileDigits, isReachableBy, isValidPhone, phoneCountry, splitPhone, storedPhone, toE164 } from '@/lib/shared/phone'
import { zPhone, zPhoneFor } from '@/lib/shared/validate'

describe('toE164 in an Indian store', () => {
  it('is the rule sms.ts and whatsapp.ts had', () => {
    expect(toE164('9876543210', 'IN')).toBe('+919876543210')
    expect(toE164('98765 43210', 'IN')).toBe('+919876543210')
    expect(toE164('919876543210', 'IN')).toBe('+919876543210')
    expect(toE164('+91 98765-43210', 'IN')).toBe('+919876543210')
    expect(toE164('0919876543210', 'IN')).toBe('+919876543210')
  })

  it('does not check the first digit, and passes any other + number through as typed', () => {
    expect(toE164('1234567890', 'IN')).toBe('+911234567890')
    expect(toE164(' +1 415 555 0123 ', 'IN')).toBe('+1 415 555 0123')
  })

  it('is null for anything else', () => {
    expect(toE164('12345', 'IN')).toBeNull()
    expect(toE164('09876543210', 'IN')).toBeNull()
    expect(toE164('', 'IN')).toBeNull()
    expect(toE164(null, 'IN')).toBeNull()
    expect(toE164(undefined, 'IN')).toBeNull()
  })

  it('reads an empty or unknown country as India', () => {
    expect(toE164('9876543210', '')).toBe('+919876543210')
    expect(toE164('9876543210', 'XX')).toBe('+919876543210')
  })
})

describe('toE164 elsewhere', () => {
  it('takes a + or 00 number whose calling code exists, 8 to 15 digits in all', () => {
    expect(toE164('+49 1512 3456789', 'DE')).toBe('+4915123456789')
    expect(toE164('0049 1512 3456789', 'DE')).toBe('+4915123456789')
    expect(toE164('+91 98765 43210', 'DE')).toBe('+919876543210')
    expect(toE164('+999 1234 5678', 'DE')).toBeNull()
    expect(toE164('+49 123', 'DE')).toBeNull()
    expect(toE164('+49 1234 5678 9012 3456', 'DE')).toBeNull()
  })

  it('reads a bare number as national: one trunk 0 comes off', () => {
    expect(toE164('01512 3456789', 'DE')).toBe('+4915123456789')
    expect(toE164('1512 3456789', 'DE')).toBe('+4915123456789')
    expect(toE164('07911 123456', 'GB')).toBe('+447911123456')
    expect(toE164('01512 3456789', 'de')).toBe('+4915123456789')
  })

  it('never adds +91: a bare 10-digit number in a German store is German', () => {
    expect(toE164('9876543210', 'DE')).toBe('+499876543210')
    expect(toE164('919876543210', 'DE')).toBe('+49919876543210')
  })

  it('keeps the 0 in Italy, San Marino and Vatican City', () => {
    expect(toE164('06 1234 5678', 'IT')).toBe('+390612345678')
    expect(toE164('312 345 6789', 'IT')).toBe('+393123456789')
    expect(toE164('0549 123456', 'SM')).toBe('+3780549123456')
    expect(toE164('06 6988 1234', 'VA')).toBe('+390669881234')
  })

  it('lets US and Canadian numbers start with a 1', () => {
    expect(toE164('1 (415) 555-0123', 'US')).toBe('+14155550123')
    expect(toE164('(415) 555-0123', 'US')).toBe('+14155550123')
    expect(toE164('1 506 234 5678', 'CA')).toBe('+15062345678')
  })

  it("drops Hungary's 06", () => {
    expect(toE164('06 20 123 4567', 'HU')).toBe('+36201234567')
    expect(toE164('20 123 4567', 'HU')).toBe('+36201234567')
  })

  it("drops the (0) written into an international number", () => {
    expect(toE164('+44 (0)7911 123456', 'GB')).toBe('+447911123456')
    expect(toE164('0044 (0)20 7946 0000', 'IT')).toBe('+442079460000')
    expect(toE164('(0)30 23125001', 'DE')).toBe('+493023125001')
  })

  it('keeps the 0 of an Italian (0), which belongs to the number', () => {
    expect(toE164('+39 (0)6 12345678', 'DE')).toBe('+390612345678')
    expect(toE164('0039 (0)6 12345678', 'IT')).toBe('+390612345678')
    expect(toE164('(0)6 12345678', 'it')).toBe('+390612345678')
    expect(toE164('+378 (0)549 123456', 'IT')).toBe('+3780549123456')
  })

  it('is null for no number', () => {
    expect(toE164('abc', 'DE')).toBeNull()
    expect(toE164('   ', 'DE')).toBeNull()
  })
})

describe('storedPhone', () => {
  it("keeps an Indian store's 10 digits", () => {
    expect(storedPhone('9876543210', 'IN')).toBe('9876543210')
    expect(storedPhone('919876543210', 'IN')).toBe('9876543210')
    expect(storedPhone('+91 98765 43210', 'IN')).toBe('9876543210')
  })

  it('is null in an Indian store for any other form', () => {
    expect(storedPhone('09876543210', 'IN')).toBeNull()
    expect(storedPhone('0919876543210', 'IN')).toBeNull()
    expect(storedPhone('+14155550123', 'IN')).toBeNull()
    expect(storedPhone('', 'IN')).toBeNull()
    expect(storedPhone(null, 'IN')).toBeNull()
  })

  it('is E.164 anywhere else', () => {
    expect(storedPhone('01512 3456789', 'DE')).toBe('+4915123456789')
    expect(storedPhone('+4915123456789', 'DE')).toBe('+4915123456789')
    expect(storedPhone('9876543210', 'DE')).toBe('+499876543210')
    expect(storedPhone('abc', 'DE')).toBeNull()
  })
})

describe('indianMobileDigits', () => {
  it('keeps the ten digits of a pasted number, whatever came around them', () => {
    for (const pasted of ['90000 00021', '90000-00021', '+91 90000 00021', '+91-90000-00021', '0091 90000 00021', '091 90000 00021', '090000 00021', '(+91) 90000 00021']) {
      expect(indianMobileDigits(pasted)).toBe('9000000021')
    }
  })

  it('stops typing at ten digits, as the field did', () => {
    expect(indianMobileDigits('9')).toBe('9')
    expect(indianMobileDigits('900000002')).toBe('900000002')
    expect(indianMobileDigits('90000000215')).toBe('9000000021')
    // An eleventh digit typed after a number that starts with 91 is no country code.
    expect(indianMobileDigits('91234567890')).toBe('9123456789')
    expect(indianMobileDigits('')).toBe('')
  })
})

describe('isReachableBy', () => {
  it('reaches Indian numbers by SMS and WhatsApp', () => {
    expect(isReachableBy('sms', '+919876543210')).toBe(true)
    expect(isReachableBy('whatsapp', '+919876543210')).toBe(true)
    expect(isReachableBy('sms', '+91 98765 43210')).toBe(true)
  })

  it('reaches no other country, and no number that is not E.164', () => {
    expect(isReachableBy('sms', '+4915123456789')).toBe(false)
    expect(isReachableBy('whatsapp', '+4915123456789')).toBe(false)
    expect(isReachableBy('whatsapp', '+14155550123')).toBe(false)
    expect(isReachableBy('sms', '+9198765432')).toBe(false)
    expect(isReachableBy('sms', '9876543210')).toBe(false)
    expect(isReachableBy('sms', '')).toBe(false)
  })
})

describe('PHONE_COUNTRIES', () => {
  it('has every country with its calling code', () => {
    expect(PHONE_COUNTRIES).toHaveLength(Object.keys(COUNTRIES).length)
    expect(PHONE_COUNTRIES.find(c => c.iso === 'DE')).toMatchObject({ code: '49', len: [10, 11] })
    expect(phoneCountry('PL')).toMatchObject({ code: '48' })
    expect(phoneCountry('PL').len).toBeUndefined()
  })

  it('adds Ireland, the Netherlands, Spain and Italy with their lengths', () => {
    expect(phoneCountry('IE')).toMatchObject({ code: '353', len: [9] })
    expect(phoneCountry('NL')).toMatchObject({ code: '31', len: [9] })
    expect(phoneCountry('ES')).toMatchObject({ code: '34', len: [9] })
    expect(phoneCountry('IT')).toMatchObject({ code: '39', len: [9, 10] })
  })

  it('reads an unknown code as India', () => {
    expect(phoneCountry('xx').iso).toBe('IN')
    expect(phoneCountry('de').iso).toBe('DE')
  })
})

describe('splitPhone', () => {
  it('reads a shared calling code as the fallback when it shares it, else as the main country', () => {
    expect(splitPhone('+15062345678', 'CA')).toMatchObject({ country: { iso: 'CA' }, national: '5062345678' })
    expect(splitPhone('+15062345678')).toMatchObject({ country: { iso: 'US' } })
    expect(splitPhone('+447911123456', 'JE')).toMatchObject({ country: { iso: 'JE' } })
    expect(splitPhone('+447911123456', 'DE')).toMatchObject({ country: { iso: 'GB' }, national: '7911123456' })
  })

  it('splits the countries the old list missed', () => {
    expect(splitPhone('+353851234567')).toMatchObject({ country: { iso: 'IE' }, national: '851234567' })
  })

  it('treats a value without + as national to the fallback', () => {
    expect(splitPhone('01512345678', 'DE')).toMatchObject({ country: { iso: 'DE' }, national: '01512345678' })
  })
})

describe('isValidPhone', () => {
  it('checks the length where one is known', () => {
    expect(isValidPhone('+353851234567')).toBe(true)
    expect(isValidPhone('+35385123456')).toBe(false)
    expect(isValidPhone('+31612345678')).toBe(true)
    expect(isValidPhone('+34612345678')).toBe(true)
    expect(isValidPhone('+393123456789')).toBe(true)
  })

  it('takes any E.164 length where none is known, and needs a calling code', () => {
    expect(isValidPhone('+48123456789')).toBe(true)
    expect(isValidPhone('+0123456789')).toBe(false)
    expect(isValidPhone('+9991234567')).toBe(false)
    expect(isValidPhone('4915123456789')).toBe(false)
  })
})

describe('zPhoneFor', () => {
  it('is zPhone itself for India', () => {
    expect(zPhoneFor('IN')).toBe(zPhone)
    expect(zPhoneFor('')).toBe(zPhone)
  })

  it("outputs storedPhone's form elsewhere", () => {
    expect(zPhoneFor('DE').parse(' 01512 3456789 ')).toBe('+4915123456789')
    expect(zPhoneFor('US').parse('(415) 555-0123')).toBe('+14155550123')
  })

  it("fails with 'invalidFormat'", () => {
    const result = zPhoneFor('DE').safeParse('12')
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('invalidFormat')
  })
})
