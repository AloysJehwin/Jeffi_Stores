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

  it("prints India's loose amounts whole or with both decimals", () => {
    for (const v of [0, 99, 2500, 1999.99, 1234567]) {
      expect(looseMoney(v, 'INR', 'en')).toBe(`\u20B9${v.toLocaleString('en-IN')}`)
    }
    expect(looseMoney(2500.5, 'INR', 'en')).toBe('\u20B92,500.50')
  })

  it("prints another currency with that currency's own decimals", () => {
    expect(looseMoney(2500, 'USD', 'en')).toBe('$2,500.00')
    expect(looseMoney(1503.9, 'EUR', 'en')).toBe('€1,503.90')
    expect(looseMoney(1299.6, 'JPY', 'en')).toBe('¥1,300')
  })
})
