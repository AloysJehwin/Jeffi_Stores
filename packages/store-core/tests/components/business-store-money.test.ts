import { describe, it, expect } from 'vitest'
import { currencySymbol, looseMoney } from '@/components/business/store-money'

describe('business portal money', () => {
  it('gives the sign a label shows, or the code when there is none', () => {
    expect(currencySymbol('INR', 'en')).toBe('₹')
    expect(currencySymbol('INR', 'hi')).toBe('₹')
    expect(currencySymbol('USD', 'en')).toBe('$')
    expect(currencySymbol('EUR', 'en')).toBe('€')
    expect(currencySymbol('AED', 'en')).toBe('AED')
    expect(currencySymbol('XYZ', 'en')).toBe('₹')
  })

  it("prints India's loose amounts exactly as the rupee sign and en-IN grouping did", () => {
    for (const v of [0, 99, 2500, 2500.5, 1999.99, 1234567.891]) {
      expect(looseMoney(v, 'INR', 'en')).toBe(`\u20B9${v.toLocaleString('en-IN')}`)
    }
  })

  it('uses the store currency elsewhere, without decimals for yen', () => {
    expect(looseMoney(2500, 'USD', 'en')).toBe('$2,500')
    expect(looseMoney(2500.5, 'USD', 'en')).toBe('$2,500.5')
    expect(looseMoney(1299.6, 'JPY', 'en')).toBe('¥1,300')
  })
})
