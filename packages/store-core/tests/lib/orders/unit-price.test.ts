import { describe, it, expect } from 'vitest'
import { soldUnitPrice, soldUnitPriceSql } from '@/lib/orders/unit-price'

describe('soldUnitPrice', () => {
  it('is the stored price where price times quantity is the total, rounding aside', () => {
    expect(soldUnitPrice({ unit_price: '220.00', quantity: '3', total_price: '660.00' })).toBe(220)
    expect(soldUnitPrice({ unit_price: '123.45', quantity: '0.333', total_price: '41.11' })).toBe(123.45)
    expect(soldUnitPrice({ unit_price: '0', quantity: '1', total_price: '0' })).toBe(0)
  })

  it("is the line's total by its quantity where the price is a piece's or stands before a discount", () => {
    // Three boxes of ten from a quotation: ₹22.00 a piece.
    expect(soldUnitPrice({ unit_price: '22.00', quantity: '3', total_price: '660.00' })).toBe(220)
    expect(soldUnitPrice({ unit_price: '105.00', quantity: '2', total_price: '189.00' })).toBe(94.5)
  })

  it('falls back to the stored price without a total or a quantity', () => {
    expect(soldUnitPrice({ unit_price: '50', quantity: '2' })).toBe(50)
    expect(soldUnitPrice({ unit_price: '50', quantity: '0', total_price: '0' })).toBe(50)
  })

  it('reads the same in SQL, for any alias', () => {
    expect(soldUnitPriceSql('l')).toMatch(/l\.unit_price \* l\.quantity - l\.total_price.*ROUND\(l\.total_price \/ l\.quantity, 2\)/s)
  })
})
