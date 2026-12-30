import { describe, expect, it } from 'vitest'
import { readTypedAmount, typedAmount } from '@jeffi/i18n'

const euros = (text: string, locale = 'de') => readTypedAmount(text, 'EUR', locale)

describe('readTypedAmount', () => {
  it('reads both ways of writing an amount in every language', () => {
    for (const locale of ['de', 'en', 'fr', 'es', 'pt', 'id', 'ar', 'hi']) {
      expect([euros('913,20', locale), euros('913.20', locale), euros('913,2', locale), euros('913', locale)], locale).toEqual([913.2, 913.2, 913.2, 913])
      expect([euros('1.234,50', locale), euros('1,234.50', locale), euros('1234,50', locale), euros('1.234.567', locale)], locale).toEqual([1234.5, 1234.5, 1234.5, 1234567])
    }
    expect([euros(' 1 234,50 '), euros('1\u202f234,50', 'fr'), euros("1'234.50"), euros('1\u2019234')]).toEqual([1234.5, 1234.5, 1234.5, 1234])
  })

  it('takes one sign before three digits as the page writes it, and asks again where that is no amount', () => {
    expect([euros('1.234', 'de'), euros('1.234', 'es'), euros('1,234', 'en'), readTypedAmount('1,234', 'INR', 'hi')]).toEqual([1234, 1234, 1234, 1234])
    expect([euros('1.234', 'en'), euros('1,234', 'de'), euros('1.234', 'fr'), readTypedAmount('1.234', 'INR', 'en')]).toEqual([null, null, null, null])
  })

  it('reads Indian groups', () => {
    expect([readTypedAmount('12,34,567.50', 'INR', 'en'), readTypedAmount('1,23,456', 'INR', 'ta')]).toEqual([1234567.5, 123456])
  })

  it('has no decimals in yen', () => {
    expect(['4950', '4,950', '4.950', '4950.00', '49.50'].map(text => readTypedAmount(text, 'JPY', 'en'))).toEqual([4950, 4950, 4950, 4950, null])
  })

  it('reads the digits of an Arabic keyboard', () => {
    expect([euros('\u0669\u0661\u0663\u066b\u0662\u0660', 'ar'), euros('\u0661\u066c\u0662\u0663\u0664\u066b\u0665', 'ar'), euros('\u06f5\u06f0', 'ar')]).toEqual([913.2, 1234.5, 50])
  })

  it('asks again for anything else', () => {
    for (const text of ['', ' ', '.', ',', 'abc', '12a', '-5', '1.2.3', '1.234.50', '1,234.567', '0.500', '913 20', '1234 567', '9e3', '913,205']) {
      expect(euros(text), text).toBeNull()
    }
  })
})

describe('typedAmount', () => {
  it('writes the amount as the page does, without sign and groups', () => {
    expect([typedAmount(1234.5, 'EUR', 'de'), typedAmount(1234.5, 'EUR', 'en'), typedAmount(1234.5, 'EUR', 'fr'), typedAmount(4950, 'JPY', 'de')]).toEqual(['1234,50', '1234.50', '1234,50', '4950'])
    // Rupees as before, in every language.
    expect([typedAmount(1234.5, 'INR', 'en'), typedAmount(1234, 'INR', 'hi')]).toEqual(['1234.50', '1234.00'])
    expect([typedAmount(1500, 'EUR', 'de', 0), typedAmount(1499.5, 'EUR', 'de', 0), typedAmount(1499.5, 'INR', 'en', 0)]).toEqual(['1500', '1499,5', '1499.5'])
  })

  it('writes what readTypedAmount reads', () => {
    for (const locale of ['de', 'en', 'fr', 'ar', 'ta']) {
      for (const amount of [0.05, 913.2, 1234, 1234567.89]) expect(readTypedAmount(typedAmount(amount, 'EUR', locale), 'EUR', locale), locale).toBe(amount)
    }
  })
})
