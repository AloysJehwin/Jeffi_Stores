import { describe, expect, it } from 'vitest'
import { currencySign, isRupees, plainPrice, signedAmount, storeCurrency } from '@/components/visitor/prices'

describe('plainPrice', () => {
  it('prints rupees as the cards always did: the sign before a plain Indian-grouped number', () => {
    for (const n of [0, 0.5, 499, 1234, 1234.5, 1234.567, 12345678.9]) {
      expect(plainPrice(n, 'INR')).toBe(`\u20B9${n.toLocaleString('en-IN')}`)
      expect(plainPrice(n, 'INR', 'hi')).toBe(`\u20B9${n.toLocaleString('en-IN')}`)
    }
  })

  it('caps rupee decimals at maxDigits', () => {
    expect(plainPrice(1234.567, 'INR', 'en', 2)).toBe(`\u20B9${(1234.567).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`)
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
