import { describe, expect, it } from 'vitest'
import { bandLabel, formatAmount, moneySignOf } from '../../client/src/lib/money'

// The app's amounts: rupees exactly as the screens wrote them before, other currencies in Intl's currency style.
const AMOUNTS = [0, 5, 12.5, 1249, 1504.5, 123456.789, -12.5]

describe('formatAmount in rupees', () => {
  it('keeps every old form', () => {
    for (const n of AMOUNTS) {
      const two = n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      expect(formatAmount(n, 'INR', 'en')).toBe(`₹${two}`)
      expect(formatAmount(n, 'INR', 'en', 'trim')).toBe(`₹${two.replace(/\.00$/, '')}`)
      expect(formatAmount(n, 'INR', 'en', 'whole')).toBe(`₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`)
      expect(formatAmount(n, 'INR', 'en', 'loose')).toBe(`₹${n.toLocaleString('en-IN')}`)
      expect(formatAmount(n, 'INR', 'en', 'loose2')).toBe(`₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`)
      expect(formatAmount(n, 'INR', 'en', 'bare0')).toBe(`₹${n.toFixed(0)}`)
      expect(formatAmount(n, 'INR', 'en', 'raw')).toBe(`₹${n}`)
      expect(formatAmount(n, 'INR', 'en', 'bare')).toBe(`₹${n.toFixed(2)}`)
      expect(formatAmount(n, 'INR', 'en', 'milli')).toBe(`₹${n.toLocaleString('en-IN', { minimumFractionDigits: 3 })}`)
      expect(formatAmount(n, 'INR', 'en', 'currency')).toBe(n.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }))
    }
  })

  it('reads the same in every language', () => {
    expect(formatAmount(1504.5, 'INR', 'hi')).toBe('₹1,504.50')
    expect(formatAmount(150000, 'INR', 'ta', 'whole')).toBe('₹1,50,000')
  })

  it('takes numeric strings and nothing as zero, as inr did', () => {
    expect(formatAmount('99.9', 'INR', 'en')).toBe('₹99.90')
    expect(formatAmount(null, 'INR', 'en')).toBe('₹0.00')
    expect(formatAmount(undefined, 'INR', 'en', 'trim')).toBe('₹0')
  })
})

describe('formatAmount in other currencies', () => {
  it('uses the currency style and its own decimals', () => {
    expect(formatAmount(1504.5, 'EUR', 'en')).toBe('€1,504.50')
    expect(formatAmount(150000, 'EUR', 'en')).toBe('€150,000.00')
    expect(formatAmount(-5, 'USD', 'en')).toBe('-$5.00')
    expect(formatAmount(1504, 'JPY', 'en')).toBe('¥1,504')
  })

  it('drops decimals only from whole amounts in trim and loose', () => {
    expect(formatAmount(500, 'EUR', 'en', 'trim')).toBe('€500')
    expect(formatAmount(12.5, 'EUR', 'en', 'trim')).toBe('€12.50')
    expect(formatAmount(12.5, 'EUR', 'en', 'loose')).toBe('€12.50')
    expect(formatAmount(1504.4, 'EUR', 'en', 'whole')).toBe('€1,504')
    expect(formatAmount(1504.5, 'EUR', 'en', 'bare')).toBe('€1504.50')
    expect(formatAmount(1504.5, 'EUR', 'en', 'bare0')).toBe('€1505')
    expect(formatAmount(1500, 'EUR', 'en', 'raw')).toBe('€1,500')
    expect(formatAmount(12.345, 'EUR', 'en', 'loose2')).toBe('€12.35')
    expect(formatAmount(-12.5, 'EUR', 'en', 'currency')).toBe('-€12.50')
  })
})

describe('bandLabel', () => {
  const words = { under: (p: string) => `Under ${p}`, from: (p: string) => `From ${p}` }
  const bands = (currency: string, locale: string) =>
    [[0, 500], [500, 2000], [2000, 10000], [10000, 0]].map(([min, max]) => bandLabel(min, max, currency, locale, words).replace(/\s/g, ' '))

  it('keeps the rupee chips as they were', () => {
    expect(bands('INR', 'en')).toEqual(['Under ₹500', '₹500–₹2k', '₹2k–₹10k', '₹10k+'])
    expect(bands('INR', 'hi')).toEqual(bands('INR', 'en'))
  })

  it('writes any other currency one way, in full', () => {
    expect(bands('EUR', 'de')).toEqual(['Under 500 €', '500 €–2.000 €', '2.000 €–10.000 €', 'From 10.000 €'])
    expect(bands('USD', 'en')).toEqual(['Under $500', '$500–$2,000', '$2,000–$10,000', 'From $10,000'])
  })
})

describe('moneySignOf', () => {
  it('gives the sign, or the code where there is none', () => {
    expect(moneySignOf('INR')).toBe('₹')
    expect(moneySignOf('EUR')).toBe('€')
    expect(moneySignOf('AED')).toBe('AED')
  })
})
