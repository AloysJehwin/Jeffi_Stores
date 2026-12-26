import { describe, expect, it } from 'vitest'
import {
  bandAmount, currencySign, isRupees, openBand, plainPrice, priceCuts, shortBandAmount, signedAmount, storeCurrency, withSign,
} from '@/components/visitor/prices'

describe('priceCuts', () => {
  it('keeps the four rupee bands whatever the range', () => {
    expect(priceCuts(99, 12500, 'INR')).toEqual([500, 2000, 10000])
    expect(priceCuts(0, 0, null)).toEqual([500, 2000, 10000])
  })

  it('splits other currencies over the store range at round prices', () => {
    expect(priceCuts(5, 500, 'USD')).toEqual([20, 100, 200])
    expect(priceCuts(300, 30000, 'JPY')).toEqual([2000, 5000, 10000])
    expect(priceCuts(19.99, 249.99, 'EUR')).toEqual([50, 100])
  })

  it('answers no bands for an unknown or narrow range', () => {
    expect(priceCuts(0, 0, 'USD')).toEqual([])
    expect(priceCuts(12, 12, 'USD')).toEqual([])
    expect(priceCuts(Number.NaN, Number.NaN, 'USD')).toEqual([])
  })
})

describe('band amounts', () => {
  it('prints rupee bounds as the filters always did', () => {
    expect([500, 2000, 10000].map(n => bandAmount(n, 'INR'))).toEqual(['\u20B9500', '\u20B92,000', '\u20B910,000'])
    expect([500, 2000, 10000].map(n => shortBandAmount(n, 'INR'))).toEqual(['\u20B9500', '\u20B92k', '\u20B910k'])
  })

  it('prints other currencies in whole units, thousands in full', () => {
    expect(bandAmount(50, 'USD')).toBe('$50')
    expect(shortBandAmount(2500, 'JPY')).toBe('¥2,500')
    expect(shortBandAmount(2000, 'CHF').replace(/\s/, ' ')).toBe('CHF 2,000')
    expect([500, 2000].map(n => shortBandAmount(n, 'EUR', 'de').replace(/\s/, ' '))).toEqual(['500 €', '2.000 €'])
  })

  it('ends the last band with a plus in rupees and in words elsewhere', () => {
    const from = (price: string) => `From ${price}`
    expect(openBand('\u20B910k', 'INR', from)).toBe('\u20B910k+')
    expect(openBand('\u20B910,000', null, from)).toBe('\u20B910,000+')
    expect(openBand('$200', 'USD', from)).toBe('From $200')
  })
})

describe('plainPrice', () => {
  it('prints whole rupees as the cards always did: the sign before a plain Indian-grouped number', () => {
    for (const n of [0, 499, 1234, 12345678]) {
      expect(plainPrice(n, 'INR')).toBe(`\u20B9${n.toLocaleString('en-IN')}`)
      expect(plainPrice(n, 'INR', 'hi')).toBe(`\u20B9${n.toLocaleString('en-IN')}`)
    }
  })

  it('keeps both decimals of any other rupee price', () => {
    expect([0.5, 23.6, 1234.567, 12345678.9].map(n => plainPrice(n, 'INR'))).toEqual(['\u20B90.50', '\u20B923.60', '\u20B91,234.57', '\u20B91,23,45,678.90'])
  })

  it('reads India when the currency is unknown', () => {
    expect(plainPrice(1234, null)).toBe(plainPrice(1234, 'INR'))
    expect(storeCurrency(undefined)).toBe('INR')
    expect(isRupees('')).toBe(true)
  })

  it('gives other currencies their own digits', () => {
    expect(plainPrice(1234.5, 'USD')).toBe('$1,234.50')
    expect(plainPrice(1234, 'USD')).toBe('$1,234.00')
    expect(plainPrice(1234.4, 'JPY')).toBe('¥1,234')
    expect(plainPrice(1234.5, 'EUR')).toBe('€1,234.50')
    expect(isRupees('USD')).toBe(false)
  })
})

describe('currencySign', () => {
  it('answers the sign printed before an amount', () => {
    expect(currencySign('INR')).toBe('\u20B9')
    expect(currencySign('USD')).toBe('$')
    expect(currencySign('EUR')).toBe('€')
    expect(currencySign('GBP')).toBe('£')
    expect(currencySign(null)).toBe('\u20B9')
  })
})

describe('signedAmount', () => {
  it('keeps the rupee log style', () => {
    expect(signedAmount(1234.4, 'INR')).toBe('\u20B91234')
    expect(signedAmount(12.5, 'INR', 2)).toBe('\u20B912.50')
  })

  it('spaces a sign written in letters', () => {
    expect(signedAmount(1234, 'USD')).toBe('$1234')
    expect(signedAmount(1234, 'CHF')).toBe('CHF 1234')
  })
})

describe('withSign', () => {
  it('puts the sign before amount text, spaced after letters', () => {
    expect(withSign('1299', 'INR')).toBe('\u20B91299')
    expect(withSign('1299', null)).toBe('\u20B91299')
    expect(withSign('12.50', 'USD')).toBe('$12.50')
    expect(withSign('12', 'CHF')).toBe('CHF 12')
  })
})
