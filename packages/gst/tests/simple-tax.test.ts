import { describe, it, expect } from 'vitest'
import { taxPaperRows } from '../src/order-tax'
import { discountShares, lessBusiness, paperTax, ratesFor, spread, spreadWithin, workOutTax, type TaxInput, type TaxRate } from '../src/simple-tax'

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

describe('taxPaperRows', () => {
  /** A database holding one paper: answers its reads and keeps its writes. */
  const paper = (head: Record<string, unknown>, lines: Record<string, unknown>[], rates: Record<string, unknown>[]) => {
    const writes: unknown[][] = []
    const query = async (sql: string, params: unknown[] = []) => {
      if (/^UPDATE/.test(sql)) writes.push([sql.split(' ')[1], ...params])
      return { rows: /FROM tax_rates/.test(sql) ? rates : /LEFT JOIN products/.test(sql) ? lines : [head] }
    }
    return { query, writes }
  }
  const store = (country: string, more = {}) => ({ country, isIndia: country === 'IN', taxRegime: 'simple' as const, ...more })

  it('finds the tax in a quotation whose prices hold it, and keeps its total', async () => {
    const db = paper({ currency: 'EUR', tax_lines: null, state: '' }, [{ id: 'a', amount: '119.0000', tax_class: 'standard' }, { id: 'b', amount: '10.7000', tax_class: 'reduced' }],
      [{ name: 'VAT', country: 'DE', tax_class: 'standard', rate: '19' }, { name: 'VAT', country: 'DE', tax_class: 'reduced', rate: '7' }])
    const out = await taxPaperRows(db, 'quotations', 'q1', store('DE', { pricesIncludeTax: true }))
    expect(out).toMatchObject({ total_amount: 129.7, tax_amount: 19.7, prices_include_tax: true })
    expect(db.writes).toEqual([['quotations', 'q1', 129.7, JSON.stringify([{ name: 'VAT', rate: 19, taxable: 100, amount: 19 }, { name: 'VAT', rate: 7, taxable: 10, amount: 0.7 }]), true]])
  })

  it("adds the store's own state tax to a counter sale, line by line", async () => {
    const db = paper({ currency: 'USD', tax_lines: null, state: 'California' }, [{ id: 'a', amount: 100, tax_class: 'standard' }, { id: 'b', amount: 20, tax_class: 'exempt' }],
      [{ name: 'Sales tax', country: 'US', region: 'CA', region_name: 'California', tax_class: 'standard', rate: '7.25' }])
    await taxPaperRows(db, 'cash_sales', 's1', store('US', { pricesIncludeTax: false }))
    expect(db.writes).toEqual([
      ['cash_sale_items', 'a', 7.25, 100, 7.25],
      ['cash_sale_items', 'b', 0, 0, 0],
      ['cash_sales', 's1', 127.25, JSON.stringify([{ name: 'Sales tax', rate: 7.25, taxable: 100, amount: 7.25 }]), false, 7.25, 100],
    ])
  })

  it('leaves an Indian paper alone, and one of a store that charges no tax', async () => {
    const db = paper({ currency: 'EUR', tax_lines: null }, [{ id: 'a', amount: 1 }], [])
    expect(await taxPaperRows(db, 'cash_sales', 's1', { ...store('IN'), taxRegime: 'in_gst' })).toBeNull()
    expect(await taxPaperRows(db, 'quotations', 'q1', { ...store('DE'), taxRegime: 'none' })).toBeNull()
    expect(db.writes).toEqual([])
  })
})

it('paperTax reads the columns: nothing for GST or no tax, what came on top otherwise', () => {
  const lines = [{ name: 'GST', rate: 5, taxable: 100, amount: 5.1 }, { name: 'QST', rate: 9.975, taxable: 100, amount: 9.98 }]
  expect(paperTax({ tax_lines: null })).toBeNull()
  expect(paperTax({ tax_lines: [], prices_include_tax: true })).toBeNull()
  expect(paperTax({ tax_lines: lines, prices_include_tax: false })).toEqual({ lines, included: false, added: 15.08 })
  expect(paperTax({ tax_lines: lines, prices_include_tax: true })?.added).toBe(0)
})

it("splits an order's discounts over its goods lines so that they add up", () => {
  // 1,000 agreed at 10% and 500 with none: the 100 business discount falls on the first, a 70 coupon on 900 and 500.
  expect(discountShares([1000, 500], 70, 100, 'EUR', [10, 0])).toEqual([145, 25])
  // None agreed: by value, the cent left over to the largest remainder.
  expect(discountShares([33.33, 33.33, 33.34], 10, 0, 'EUR')).toEqual([3.33, 3.33, 3.34])
  // Both: the business discount first, then the coupon on what is left, each rounded, as the tax takes them.
  expect(discountShares([1000, 2000], 50, 50, 'EUR')).toEqual([33.34, 66.66])
  expect(discountShares([1000, 2000], 100, 0, 'JPY')).toEqual([33, 67])
  expect(discountShares([2998], 1153.2, 0, 'EUR')).toEqual([1153.2])
  expect(discountShares([120, 80], 0, 0, 'INR')).toEqual([0, 0])
})

it('never gives a line a bigger share of the discounts than the line', () => {
  // A 500 coupon and a 120 business discount on 600 of goods: the line's share was 620, so its return gave back -20.
  expect(discountShares([600], 500, 120, 'INR', [20])).toEqual([600])
  expect(discountShares([400, 200], 500, 120, 'INR', [20, 20])).toEqual([400, 200])
  // A business discount agreed for one line, larger than it: the rest falls on the line that has room.
  expect(lessBusiness([100, 1000], [50, 0], 150, 'INR')).toEqual([0, 950])
  expect(discountShares([100, 1000], 0, 150, 'INR', [50, 0])).toEqual([100, 50])
  // What is over goes to the shares with room, by their room; all together at most the caps.
  expect(spreadWithin(90, [1, 1, 1], [10, 50, 100], 'EUR')).toEqual([10, 34.44, 45.56])
  expect(spreadWithin(500, [1, 1], [100, 200], 'INR')).toEqual([100, 200])
  // Under the caps it is spread itself.
  expect(spreadWithin(100, [1, 2], [1000, 2000], 'JPY')).toEqual(spread(100, [1, 2], 'JPY'))
})

it('takes no part of the goods below nothing when the discount is larger than they are', () => {
  const t = tax({ parts: [part(100), part(50)], discount: 200, pricesIncludeTax: false })
  expect(t.parts).toEqual([{ rate: 19, taxable: 0, tax: 0 }, { rate: 19, taxable: 0, tax: 0 }])
  expect(t.total).toBe(0)
})
