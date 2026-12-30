import { describe, it, expect } from 'vitest'
import { formatMoney } from '@jeffi/i18n'
import { money, moneyFormat, packText, priorDate, priorView, soldPrice } from '@/lib/site/data/format'


describe('theme money format', () => {
  it("prints India's prices whole or with both decimals, in any language", () => {
    for (const [v, text] of [[0, '₹0'], [99, '₹99'], [1299, '₹1,299'], [1234567, '₹12,34,567']] as const) {
      expect(money(v).formatted).toBe(text)
      expect(moneyFormat('INR', 'hi')(v)).toBe(text)
    }
    // 23.60, not 23.6: as the product's own page writes it.
    for (const v of [0.5, 23.6, 106.2, 1299.99, 1234567.891]) {
      expect(money(v).formatted).toBe(formatMoney(v))
      expect(moneyFormat('INR', 'hi')(v)).toBe(formatMoney(v))
    }
    expect(money(23.6).formatted).toBe('₹23.60')
  })

  it('drops zero cents and shows real cents in full elsewhere', () => {
    const usd = moneyFormat('USD', 'en')
    expect(usd(12)).toBe('$12')
    expect(usd(12.5)).toBe('$12.50')
    expect(usd(1299.99)).toBe('$1,299.99')
    expect(moneyFormat('EUR', 'en')(1299)).toBe('€1,299')
  })

  it('gives zero-decimal currencies no decimals', () => {
    expect(moneyFormat('JPY', 'en')(1299.6)).toBe('¥1,300')
  })

  it("falls back to India's for a code that is not a store currency", () => {
    expect(moneyFormat('XYZ')(1299)).toBe('₹1,299')
  })

  it('a pack: its price with the pack’s name, and what it holds beside it', () => {
    const pack = { unit: 'box', display_label: null, dimension: 'count', factor: 10, min_qty: 1, qty_step: 1 }
    expect(soldPrice(23.6, null)).toEqual({ price: { value: 23.6, formatted: '₹23.60' } })
    expect(soldPrice(236, pack)).toEqual({ price: { value: 236, formatted: '₹236 / box' }, pack, packNote: '1 box = 10 pc' })
    const german = packText(unit => ({ box: 'Karton', pc: 'Stück' })[unit ?? ''] ?? '', n => String(n), value => `Mindestens ${value}`)
    expect(soldPrice(236, { ...pack, min_qty: 5 }, moneyFormat('EUR', 'de'), german)).toMatchObject({
      price: { formatted: '236\u00a0€ / Karton' },
      packNote: '1 Karton = 10 Stück · Mindestens 5',
    })
  })

  it('writes a prior price in the same currency', () => {
    const p = priorView({ price: 1599, since: null }, undefined, moneyFormat('USD', 'en'))
    expect(p).toMatchObject({ value: 1599, formatted: '$1,599' })
    expect(p?.note).toContain('$1,599')
  })

  it("dates a prior price in the store's zone, India's by default", () => {
    const since = '2026-12-24T20:00:00Z'
    expect(priorDate(since, 'en')).toMatch(/25/)
    expect(priorDate(since, 'en', 'America/New_York')).toMatch(/24/)
  })
})
