import { describe, it, expect } from 'vitest'
import {
  COUNTRIES, SUPPORTED_STORE_CURRENCIES, currencyDigits, fromMinorUnits, isSupportedStoreCurrency, numberTagFor, roundMoney,
  toMinorUnits,
} from '../src'

const DINARS = ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']

describe('store currencies', () => {
  it('offers every country currency except the three-decimal dinars', () => {
    const used = new Set(Object.values(COUNTRIES).map(c => c.currency))
    const expected = [...used].filter(c => !DINARS.includes(c)).sort()
    expect(SUPPORTED_STORE_CURRENCIES).toEqual(expected)
    for (const dinar of DINARS) {
      expect(used.has(dinar)).toBe(true)
      expect(isSupportedStoreCurrency(dinar)).toBe(false)
    }
    expect(Object.isFrozen(SUPPORTED_STORE_CURRENCIES)).toBe(true)
  })

  it('accepts only the stored upper-case code', () => {
    for (const code of ['INR', 'USD', 'EUR', 'GBP', 'AED', 'JPY', 'SGD', 'AUD', 'CAD']) expect(isSupportedStoreCurrency(code)).toBe(true)
    expect(isSupportedStoreCurrency('usd')).toBe(false)
    expect(isSupportedStoreCurrency('XXX')).toBe(false)
    expect(isSupportedStoreCurrency('')).toBe(false)
  })

  it('knows which currencies have no minor unit', () => {
    for (const code of ['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX', 'XOF', 'XAF', 'XPF']) expect(currencyDigits(code)).toBe(0)
    for (const code of ['INR', 'USD', 'EUR', 'GBP', 'AED', 'HUF', 'TWD', 'IDR']) expect(currencyDigits(code)).toBe(2)
    expect(currencyDigits('jpy')).toBe(0)
    expect(currencyDigits('ABC')).toBe(2)
    for (const code of SUPPORTED_STORE_CURRENCIES) expect([0, 2]).toContain(currencyDigits(code))
  })
})

describe('money maths', () => {
  it('rounds half away from zero at the currency digits', () => {
    expect(roundMoney(1.005, 'USD')).toBe(1.01)
    expect(roundMoney(2.675, 'USD')).toBe(2.68)
    expect(roundMoney(-1.005, 'USD')).toBe(-1.01)
    expect(roundMoney(12.344, 'INR')).toBe(12.34)
    expect(roundMoney(0.1 + 0.2, 'EUR')).toBe(0.3)
    expect(roundMoney(123456789.125, 'USD')).toBe(123456789.13)
    expect(roundMoney(1234.5, 'JPY')).toBe(1235)
    expect(roundMoney(0.5, 'JPY')).toBe(1)
    expect(roundMoney(-0.5, 'JPY')).toBe(-1)
    expect(roundMoney(1e-7, 'USD')).toBe(0)
  })

  it('never returns negative zero', () => {
    expect(Object.is(roundMoney(-0.001, 'USD'), 0)).toBe(true)
    expect(Object.is(roundMoney(-0.4, 'JPY'), 0)).toBe(true)
    expect(Object.is(toMinorUnits(-0.001, 'USD'), 0)).toBe(true)
  })

  it('converts to and from whole minor units', () => {
    expect(toMinorUnits(12.34, 'USD')).toBe(1234)
    expect(toMinorUnits(1.005, 'USD')).toBe(101)
    expect(toMinorUnits(-12.345, 'EUR')).toBe(-1235)
    expect(toMinorUnits(1234, 'JPY')).toBe(1234)
    expect(toMinorUnits(19.99, 'INR')).toBe(1999)
    expect(fromMinorUnits(1234, 'USD')).toBe(12.34)
    expect(fromMinorUnits(101, 'INR')).toBe(1.01)
    expect(fromMinorUnits(-1235, 'EUR')).toBe(-12.35)
    expect(fromMinorUnits(1234, 'JPY')).toBe(1234)
    expect(fromMinorUnits(toMinorUnits(1234.565, 'USD'), 'USD')).toBe(1234.57)
    expect(fromMinorUnits(toMinorUnits(99999.995, 'USD'), 'USD')).toBe(100000)
  })

  it('reads numeric strings from the database and passes non-numbers through', () => {
    expect(roundMoney('12.345' as unknown as number, 'INR')).toBe(12.35)
    expect(toMinorUnits('19.99' as unknown as number, 'USD')).toBe(1999)
    expect(roundMoney(Number.NaN, 'USD')).toBeNaN()
    expect(roundMoney(Number.POSITIVE_INFINITY, 'USD')).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('number tags', () => {
  it('keeps rupees on Indian grouping in every language', () => {
    expect(numberTagFor('INR', 'en')).toBe('en-IN')
    expect(numberTagFor('INR', 'hi')).toBe('en-IN')
    expect(numberTagFor('inr', 'ta')).toBe('en-IN')
    expect(numberTagFor('', 'en')).toBe('en-IN')
  })

  it('writes other currencies the Western way in English and in the language tag otherwise', () => {
    expect(numberTagFor('USD', 'en')).toBe('en-US')
    expect(numberTagFor('EUR', 'en')).toBe('en-US')
    expect(numberTagFor('JPY', 'xx')).toBe('en-US')
    expect(numberTagFor('USD', 'hi')).toBe('hi-IN-u-nu-latn')
  })
})
