import { describe, expect, it } from 'vitest'
import { round2 } from '@/lib/catalog/gst'
import { moneyCurrency, moneyText, roundStoreCents, roundStoreLine, roundStoreMoney } from '@/lib/orders/store-money'

describe('roundStoreMoney', () => {
  it('keeps round2 exactly for INR, where roundMoney would move a paisa', () => {
    expect(roundStoreMoney(1.005, 'INR')).toBe(1)
    expect(roundStoreMoney(0.045, 'INR')).toBe(0.04) // 5% of 0.90
    expect(roundStoreMoney(2.675, 'INR')).toBe(2.67)
    for (const n of [0.045, 1.005, 2.675, 10.125, 1234.5, 0.9 * 0.05, 18 / 118 * 499, -3.335]) {
      expect(roundStoreMoney(n, 'INR')).toBe(round2(n))
    }
  })

  it('reads a missing currency as INR', () => {
    expect(roundStoreMoney(1.005, null)).toBe(1)
    expect(roundStoreMoney(1.005, undefined)).toBe(1)
    expect(roundStoreMoney(1.005, ' ')).toBe(1)
    expect(moneyCurrency(null)).toBe('INR')
    expect(moneyCurrency(' usd ')).toBe('USD')
  })

  it('rounds other currencies half away from zero at their minor unit', () => {
    expect(roundStoreMoney(1.005, 'USD')).toBe(1.01)
    expect(roundStoreMoney(0.045, 'usd')).toBe(0.05)
    expect(roundStoreMoney(2.675, 'EUR')).toBe(2.68)
  })

  it('gives JPY no decimals', () => {
    expect(roundStoreMoney(1234.5, 'JPY')).toBe(1235)
    expect(roundStoreMoney(99.4, 'JPY')).toBe(99)
    expect(roundStoreMoney(-0.5, 'JPY')).toBe(-1)
    expect(roundStoreMoney(0.045, 'JPY')).toBe(0)
  })
})

describe('moneyText', () => {
  it('keeps the rupee text exactly as it was written', () => {
    expect(moneyText(123456.7, 'INR', { maximumFractionDigits: 0 })).toBe('₹1,23,457')
    expect(moneyText(123456.7, 'INR', {})).toBe('₹1,23,456.7')
    expect(moneyText(1.005, 'INR', (1.005).toFixed(2))).toBe('₹1.00')
    expect(moneyText('1234.50', 'INR')).toBe('₹1234.50')
    expect(moneyText(1234.5, null)).toBe('₹1234.5')
  })

  it('writes other currencies in their own symbol and digits', () => {
    expect(moneyText(1234.5, 'USD')).toBe('$1,234.50')
    expect(moneyText(1234.5, 'USD', '1234.50')).toBe('$1,234.50')
    expect(moneyText(1234.5, 'USD', { maximumFractionDigits: 0 })).toBe('$1,235')
    expect(moneyText('1234.50', 'JPY')).toBe('¥1,235')
    expect(moneyText(99999.99, 'EUR')).toBe('€99,999.99')
  })
})

describe('roundStoreCents', () => {
  it('keeps Math.round(n * 100) / 100 exactly for INR', () => {
    for (const n of [1.005, 0.045, 2.675, 149.995, -10.125, 18 / 118 * 499]) expect(roundStoreCents(n, 'INR')).toBe(Math.round(n * 100) / 100)
  })
  it('rounds other currencies at their own minor unit', () => {
    expect(roundStoreCents(1.005, 'USD')).toBe(1.01)
    expect(roundStoreCents(1234.5, 'JPY')).toBe(1235)
  })
})

describe('roundStoreLine', () => {
  it('keeps the plain INR product, as line totals always were', () => {
    for (const n of [333.33 * 2.5, 2652966.1 * 3, 0.1 + 0.2, 101.598984]) expect(roundStoreLine(n, 'INR')).toBe(n)
    expect(roundStoreLine(333.33 * 2.5, null)).toBe(333.33 * 2.5)
  })
  it('rounds other currencies at their minor unit', () => {
    expect(roundStoreLine(333 * 2.5, 'JPY')).toBe(833)
    expect(roundStoreLine(252.5, 'jpy')).toBe(253)
    expect(roundStoreLine(2.675, 'EUR')).toBe(2.68)
    expect(roundStoreLine(19.99 * 3, 'USD')).toBe(59.97)
  })
})
