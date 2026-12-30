import { describe, expect, it } from 'vitest'
import { cartLineMrp, cartLineTotal, cartLineUnitPrice, type PricedCartLine } from '@/lib/orders/cart-line-price'

// €2 a piece, nothing saved yet: the shape loadActiveCart and GET /api/cart give.
const line = (over: Partial<PricedCartLine> = {}): PricedCartLine => ({
  quantity: 3,
  price_at_addition: 20,
  products: { base_price: 2, price_ex_gst: null },
  variant: null,
  sub_variant: null,
  ...over,
})

describe('cartLineUnitPrice with GST on', () => {
  it('takes the saved price, which already holds the unit factor', () => {
    expect(cartLineUnitPrice(line({ unit_factor: '10.000000' }), true, 'INR')).toBe(20)
    expect(cartLineUnitPrice(line({ price_at_addition: '2000.00', unit_factor: 10 }), true, 'INR')).toBe(2000)
  })

  it('falls back to the inclusive price when nothing was saved', () => {
    expect(cartLineUnitPrice(line({ price_at_addition: 0, products: { base_price: 118, price_ex_gst: 100 } }), true, 'INR')).toBe(118)
    expect(cartLineUnitPrice(line({ price_at_addition: null, variant: { price: 59, price_ex_gst: 50 } }), true, 'INR')).toBe(59)
  })
})

describe('cartLineUnitPrice with GST off', () => {
  it('charges the ex-GST price of one piece, or the inclusive one when there is none', () => {
    expect(cartLineUnitPrice(line({ products: { base_price: 1000, price_ex_gst: 847.46 } }), false, 'INR')).toBe(847.46)
    expect(cartLineUnitPrice(line({ products: { base_price: 1000, price_ex_gst: null }, unit_factor: null }), false, 'INR')).toBe(1000)
    expect(cartLineUnitPrice(line({ sub_variant: { price: 590, price_ex_gst: 500 }, variant: { price: 650, price_ex_gst: 550 } }), false, 'INR')).toBe(500)
  })

  it('charges a box of 10 at €2 a piece as €20, three boxes €60', () => {
    expect(cartLineUnitPrice(line({ unit_factor: '10.000000' }), false, 'EUR')).toBe(20)
    expect(cartLineTotal(line({ unit_factor: '10.000000' }), false, 'EUR')).toBe(60)
  })

  it('applies a length unit factor too, rounded at the currency', () => {
    // ¥333 a metre bought by the foot (0.3048 m): ¥101.4984 is ¥101 a foot, 2.5 ft ¥252.5 is ¥253.
    const feet = line({ quantity: 2.5, products: { base_price: 333, price_ex_gst: null }, unit_factor: '0.304800' })
    expect(cartLineUnitPrice(feet, false, 'JPY')).toBe(101)
    expect(cartLineTotal(feet, false, 'JPY')).toBe(253)
    // ₹333.33 a metre: ₹101.598984 is ₹101.60 a foot, and INR keeps the plain product.
    const rupees = line({ quantity: 2.5, products: { base_price: 393.33, price_ex_gst: 333.33 }, unit_factor: 0.3048 })
    expect(cartLineUnitPrice(rupees, false, 'INR')).toBe(101.6)
    expect(cartLineTotal(rupees, false, 'INR')).toBe(101.6 * 2.5)
  })

  it('reads one piece when the unit has no factor', () => {
    expect(cartLineUnitPrice(line({ unit_factor: null }), false, 'EUR')).toBe(2)
    expect(cartLineUnitPrice(line({ unit_factor: '0' }), false, 'EUR')).toBe(2)
  })

  it("uses the line's own currency when none is passed", () => {
    expect(cartLineUnitPrice(line({ unit_factor: 10, currency: 'JPY', products: { base_price: 33.35, price_ex_gst: null } }), false)).toBe(334)
    // No currency on the line reads INR: to the paisa.
    expect(cartLineUnitPrice(line({ unit_factor: 0.25, products: { base_price: 33.33, price_ex_gst: null } }), false)).toBe(8.33)
  })

  it('keeps the count unit factor of a cart answer that came without unit_factor', () => {
    expect(cartLineUnitPrice(line({ cart_item_unit: { dimension: 'count', factor: 6 } }), false, 'EUR')).toBe(12)
    expect(cartLineUnitPrice(line({ cart_item_unit: { dimension: null, factor: '6' } }), false, 'EUR')).toBe(12)
    expect(cartLineUnitPrice(line({ cart_item_unit: { dimension: 'length', factor: 100 } }), false, 'EUR')).toBe(2)
    // unit_factor read as null means one piece, whatever the cart's unit row says.
    expect(cartLineUnitPrice(line({ unit_factor: null, cart_item_unit: { dimension: 'count', factor: 6 } }), false, 'EUR')).toBe(2)
  })
})

describe('cartLineTotal', () => {
  it('gives whole yen for a fractional quantity', () => {
    // 2.5 m at ¥333 is ¥832.5, charged ¥833.
    expect(cartLineTotal(line({ quantity: 2.5, price_at_addition: 333 }), true, 'JPY')).toBe(833)
    expect(cartLineTotal(line({ quantity: '2.5', products: { base_price: 333, price_ex_gst: null } }), false, 'JPY')).toBe(833)
  })

  it('leaves the INR product as it was', () => {
    expect(cartLineTotal(line({ quantity: 2.5, price_at_addition: 333.33 }), true, 'INR')).toBe(333.33 * 2.5)
    expect(cartLineTotal(line({ quantity: 2.5, products: { base_price: 400, price_ex_gst: 333.33 } }), false, null)).toBe(333.33 * 2.5)
  })
})

describe('cartLineMrp', () => {
  const products = { mrp: 1475, gst_percentage: 18 }

  it('is the MRP as printed with GST on, the most specific one first', () => {
    expect(cartLineMrp({ products }, true)).toBe(1475)
    expect(cartLineMrp({ products, variant: { mrp: 1200 }, sub_variant: { mrp: null } }, true)).toBe(1200)
    expect(cartLineMrp({ products: {} }, true)).toBeNull()
  })

  it('drops the GST with GST off, and leaves goods without a rate alone', () => {
    expect(cartLineMrp({ products }, false)).toBe(1250)
    expect(cartLineMrp({ products: { mrp: 1475, gst_percentage: 0 } }, false)).toBe(1475)
    expect(cartLineMrp({ products: { mrp: null, gst_percentage: 18 } }, false)).toBeNull()
  })
})
