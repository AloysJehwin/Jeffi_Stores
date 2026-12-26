import { describe, it, expect } from 'vitest'
import { currencySymbol } from '../src'

describe('currencySymbol', () => {
  it('gives the sign a price box or a header shows', () => {
    expect(currencySymbol('INR')).toBe('\u20B9')
    expect(currencySymbol('EUR')).toBe('€')
    expect(currencySymbol('USD')).toBe('$')
    expect(currencySymbol('GBP')).toBe('£')
    expect(currencySymbol('JPY')).toBe('¥')
  })

  it('gives the code where the currency has no sign', () => {
    expect(currencySymbol('AED')).toBe('AED')
    expect(currencySymbol('CHF')).toBe('CHF')
  })

  it('keeps the rupee sign in every language', () => {
    for (const locale of ['en', 'hi', 'ta', 'de']) expect(currencySymbol('INR', locale)).toBe('\u20B9')
  })

  it('reads any case, and a code that is no store currency as the default', () => {
    expect(currencySymbol('eur')).toBe('€')
    expect(currencySymbol(' usd ')).toBe('$')
    expect(currencySymbol('XYZ')).toBe('\u20B9')
    expect(currencySymbol('KWD')).toBe('\u20B9')
    expect(currencySymbol('')).toBe('\u20B9')
  })
})
