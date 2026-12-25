import { describe, it, expect } from 'vitest'
import { ratesFor, spread, workOutTax, type TaxInput, type TaxRate } from '../src/simple-tax'

const rate = (country: string, percent: number, more: Partial<TaxRate> = {}): TaxRate => ({
  name: 'VAT', country, region: null, taxClass: 'standard', rate: percent, onTop: false, onShipping: true, ...more,
})
const GERMANY = [rate('DE', 19), rate('DE', 7, { taxClass: 'reduced' })]
const tax = (input: Partial<TaxInput>) =>
  workOutTax({ parts: [], rates: GERMANY, to: { country: 'DE' }, home: 'DE', pricesIncludeTax: true, currency: 'EUR', ...input })
const part = (amount: number, taxClass = 'standard') => ({ amount, taxClass })

describe('workOutTax', () => {
  it('finds the tax inside a price that includes it, shipping too', () => {
    expect(tax({ parts: [part(1499)], shipping: 4.9 })).toEqual({
      lines: [{ name: 'VAT', rate: 19, taxable: 1263.78, amount: 240.12 }],
      taxable: 1263.78, total: 240.12, added: 0,
      parts: [{ rate: 19, taxable: 1259.66, tax: 239.34 }],
    })
  })

  it('adds the tax on top of a price without it', () => {
    const t = tax({ parts: [part(100)], shipping: 10, rates: [rate('US', 7.25, { name: 'Sales tax', region: 'CA', onShipping: false })], to: { country: 'US', region: 'ca' }, home: 'US', pricesIncludeTax: false, currency: 'USD' })
    expect(t.lines).toEqual([{ name: 'Sales tax', rate: 7.25, taxable: 100, amount: 7.25 }])
    expect([t.total, t.added]).toEqual([7.25, 7.25])
  })

  it('splits two rates, with the discount and the shipping in proportion', () => {
    const t = tax({ parts: [part(60), part(40, 'reduced')], discount: 10, shipping: 5 })
    // 54 + 3 at 19%, 36 + 2 at 7%.
    expect(t.lines).toEqual([
      { name: 'VAT', rate: 19, taxable: 47.9, amount: 9.1 },
      { name: 'VAT', rate: 7, taxable: 35.51, amount: 2.49 },
    ])
    expect(t.taxable + t.total).toBeCloseTo(95, 10)
  })

  it('charges Quebec both taxes, and lets a region stand in for the country', () => {
    const canada = [rate('CA', 5, { name: 'GST' }), rate('CA', 9.975, { name: 'QST', region: 'QC', regionName: 'Québec', onTop: true }), rate('CA', 13, { name: 'HST', region: 'ON' })]
    const t = tax({ parts: [part(100)], rates: canada, to: { country: 'CA', region: 'QC' }, home: 'CA', pricesIncludeTax: false, currency: 'CAD' })
    expect(t.lines.map(l => [l.name, l.amount])).toEqual([['QST', 9.98], ['GST', 5]])
    expect(t.parts[0].rate).toBe(14.975)
    expect(ratesFor(canada, { country: 'CA', region: 'Quebec' }, 'CA', 'standard').map(r => r.name)).toEqual(['GST', 'QST'])
    expect(ratesFor(canada, { country: 'CA', region: 'ON' }, 'CA', 'standard').map(r => r.name)).toEqual(['HST'])
    expect(ratesFor(canada, { country: 'CA', region: 'AB' }, 'CA', 'standard').map(r => r.name)).toEqual(['GST'])
  })

  it('takes the store\'s own rate inside the EU, and none outside it', () => {
    expect(tax({ parts: [part(119)], to: { country: 'FR' } }).total).toBe(19)
    expect(tax({ parts: [part(119)], to: { country: 'CH' } })).toEqual({ lines: [], taxable: 0, total: 0, added: 0, parts: [{ rate: null, taxable: 0, tax: 0 }] })
    expect(tax({ parts: [part(120)], rates: [...GERMANY, rate('FR', 20)], to: { country: 'FR' } }).total).toBe(20)
    expect(tax({ parts: [part(120)], rates: [rate('GB', 20)], to: { country: 'FR' }, home: 'GB' }).lines).toEqual([])
  })

  it('shows a zero rate, leaves an exempt line out and falls back to the standard rate', () => {
    expect(tax({ parts: [part(50, 'zero')] }).lines).toEqual([{ name: 'VAT', rate: 0, taxable: 50, amount: 0 }])
    expect(tax({ parts: [part(50, 'exempt')] }).lines).toEqual([])
    expect(tax({ parts: [part(119, 'reduced')], rates: [rate('DE', 19)] }).total).toBe(19)
    expect(tax({ parts: [part(119, 'something else')] }).total).toBe(19)
  })

  it('gives the lines shares that add up, in whole yen too', () => {
    const three = tax({ parts: [part(10), part(10), part(10)] })
    expect(three.total).toBe(4.79)
    expect(three.parts.reduce((s, p) => s + p.tax, 0)).toBeCloseTo(4.79, 10)
    const yen = tax({ parts: [part(333), part(333)], rates: [rate('JP', 10, { name: '消費税' })], to: { country: 'JP' }, home: 'JP', currency: 'JPY' })
    expect(yen.lines).toEqual([{ name: '消費税', rate: 10, taxable: 605, amount: 61 }])
    expect(yen.parts.map(p => p.tax)).toEqual([31, 30])
  })

  it('spreads an amount without losing a cent', () => {
    expect(spread(10, [1, 1, 1], 'EUR')).toEqual([3.34, 3.33, 3.33])
    expect(spread(10, [0, 0], 'EUR')).toEqual([0, 0])
  })
})
