import { describe, expect, it } from 'vitest'
import { savedLinePrice } from '@/lib/documents/saved-line'

const at = (line: Parameters<typeof savedLinePrice>[0], currency = 'INR') => {
  const { price, discountPct } = savedLinePrice(line, currency)
  return `${price} less ${discountPct}%`
}

describe('the price a saved line opens with', () => {
  it('a typed invoice: its list price and discount', () => {
    expect(at({ quantity: '2.000', unit_price: '118.00', mrp: '118.00', discount_pct: '10', total_price: '212.40' })).toBe('118 less 10%')
    expect(at({ quantity: 1, unit_price: '100.00', mrp: null, discount_pct: 0, total_price: '100.00' })).toBe('100 less 0%')
  })

  it('a converted quotation: the list price, the discount written beside it or worked out from an older one', () => {
    const line = { quantity: '2.000', sold_unit_factor: '50.000000', unit_price: '106.20', mrp: '118.00', total_price: '10620.00' }
    expect(at({ ...line, discount_pct: '10' })).toBe('118 less 10%')
    expect(at({ ...line, discount_pct: '0' })).toBe('118 less 10%')
  })

  it("an order's pack below its MRP: the discount that gives what was charged, else the price charged", () => {
    expect(at({ quantity: 1, sold_unit_factor: 10, unit_price: '900.00', mrp: '100.00', discount_pct: 0, total_price: '900.00' })).toBe('100 less 10%')
    // 799 of 1,000 is no discount in two decimals of a third.
    expect(at({ quantity: 3, unit_price: '333.33', mrp: '1000.00', discount_pct: 0, total_price: '999.99' })).toBe('333.33 less 0%')
    // Above its MRP there is no discount to show.
    expect(at({ quantity: 2, unit_price: '120.00', mrp: '100.00', discount_pct: 0, total_price: '240.00' })).toBe('120 less 0%')
  })

  it('prices as fine as the total needs, in the currency’s own digits', () => {
    // Saved while GST was off: the total is the price before tax.
    expect(at({ quantity: 3, unit_price: '500.00', mrp: '500.00', discount_pct: 0, total_price: '1271.19' })).toBe('423.73 less 0%')
    expect(at({ quantity: 7, unit_price: '10.00', mrp: null, discount_pct: 0, total_price: '50.00' })).toBe('7.143 less 0%')
    expect(at({ quantity: 3, unit_price: '1000', mrp: '1000', discount_pct: 0, total_price: '3000' }, 'JPY')).toBe('1000 less 0%')
  })

  it('a free line stays free, and one without a total keeps its price', () => {
    expect(at({ quantity: 1, unit_price: '100.00', mrp: '100.00', discount_pct: '100', total_price: '0.00' })).toBe('100 less 100%')
    expect(at({ quantity: 1, unit_price: '119' })).toBe('119 less 0%')
    expect(at({ quantity: 1, unit_price: null, mrp: null, total_price: '0' })).toBe('0 less 0%')
  })
})
