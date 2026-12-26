import { describe, it, expect } from 'vitest'
import {
  applyDiscount,
  stackDiscounts,
  lineItemExGst,
  lineItemInclGst,
  lineItemFromMrpIncl,
  mrpDiscountPct,
  pickedLinePrice,
  pickUnitPrice,
  resolveLineUnitPrice,
  ownUnitPrice,
} from '@/lib/catalog/pricing'

describe('applyDiscount', () => {
  it('applies a percentage', () => {
    expect(applyDiscount(100, 30)).toBe(70)
    expect(applyDiscount(100, 0)).toBe(100)
    expect(applyDiscount(100, 100)).toBe(0)
  })
})

describe('stackDiscounts', () => {
  it('stacks multiplicatively (30% + 10% = 37%)', () => {
    expect(stackDiscounts(30, 10)).toBeCloseTo(37, 6)
  })
  it('zero stays zero', () => {
    expect(stackDiscounts(0, 0)).toBe(0)
  })
})

describe('lineItemExGst', () => {
  it('qty * rate * (1 - disc)', () => {
    expect(lineItemExGst(2, 100, 10)).toBe(180)
  })
})

describe('lineItemInclGst', () => {
  it('adds GST on top of ex-GST line', () => {
    expect(lineItemInclGst(2, 100, 0, 18)).toBeCloseTo(236, 6)
    expect(lineItemInclGst(1, 100, 10, 18)).toBeCloseTo(106.2, 6)
  })
})

describe('lineItemFromMrpIncl', () => {
  it('strips, discounts, re-adds GST — net discount preserved', () => {
    // 1 unit, MRP incl 118 (ex 100), 10% off, 18% gst → ex 90 → incl 106.2
    expect(lineItemFromMrpIncl(1, 118, 10, 18)).toBeCloseTo(106.2, 6)
  })
  it('no discount returns the MRP incl', () => {
    expect(lineItemFromMrpIncl(2, 118, 0, 18)).toBeCloseTo(236, 6)
  })
})

describe('mrpDiscountPct', () => {
  it('rounds the off-MRP percentage', () => {
    expect(mrpDiscountPct(100, 70)).toBe(30)
    expect(mrpDiscountPct(99, 70)).toBe(29) // rounded
  })
  it('returns 0 when mrp falsy or <= price', () => {
    expect(mrpDiscountPct(null, 70)).toBe(0)
    expect(mrpDiscountPct(undefined, 70)).toBe(0)
    expect(mrpDiscountPct(0, 70)).toBe(0)
    expect(mrpDiscountPct(50, 70)).toBe(0)
    expect(mrpDiscountPct(70, 70)).toBe(0)
  })
})

describe('pickedLinePrice', () => {
  it('starts at the MRP with the discount to come off, the stored one or the one the two prices make', () => {
    expect(pickedLinePrice(200, 118, 41)).toEqual({ unit_price: 200, discount_pct: 41 })
    expect(pickedLinePrice(200, 150)).toEqual({ unit_price: 200, discount_pct: 25 })
    expect(pickedLinePrice(118, 118, '0.00')).toEqual({ unit_price: 118, discount_pct: 0 })
  })
  it('costs what the shop asks when the stored discount does not say so', () => {
    // An imported option keeps no discount: MRP 632.01, sold at 514.01.
    expect(pickedLinePrice(632.01, 514.01, 0)).toEqual({ unit_price: 632.01, discount_pct: 18.67 })
    // The price was set to 110 after "50 % off 236" was typed.
    expect(pickedLinePrice(236, 110, '50.00')).toEqual({ unit_price: 236, discount_pct: 53.39 })
    // Two decimals of a percent can't name this price: it stands by itself.
    expect(pickedLinePrice(100000, 81234.56, 0)).toEqual({ unit_price: 81234.56, discount_pct: 0 })
    // An MRP typed before tax, or an old one, is no price to start from.
    expect(pickedLinePrice(100, 118, 0)).toEqual({ unit_price: 118, discount_pct: 0 })
    expect(pickedLinePrice(118, 118, 10)).toEqual({ unit_price: 118, discount_pct: 0 })
    // No price at all: the MRP less its discount, as before.
    expect(pickedLinePrice(236, 0, 50)).toEqual({ unit_price: 236, discount_pct: 50 })
  })
  it('without an MRP is the selling price, which holds the tax and the discount already', () => {
    expect(pickedLinePrice(0, 118, 10)).toEqual({ unit_price: 118, discount_pct: 0 })
    expect(pickedLinePrice(0, 0)).toEqual({ unit_price: 0, discount_pct: 0 })
  })
})

describe('pickUnitPrice', () => {
  it('GST on → inclusive price', () => {
    expect(pickUnitPrice({ inclusive: 118, exGst: 100 }, true)).toBe(118)
  })
  it('GST off → ex-GST when positive', () => {
    expect(pickUnitPrice({ inclusive: 118, exGst: 100 }, false)).toBe(100)
  })
  it('GST off → falls back to inclusive when ex is null/0', () => {
    expect(pickUnitPrice({ inclusive: 118, exGst: null }, false)).toBe(118)
    expect(pickUnitPrice({ inclusive: 118, exGst: 0 }, false)).toBe(118)
  })
  it('treats missing inclusive as 0', () => {
    expect(pickUnitPrice({ inclusive: null, exGst: null }, true)).toBe(0)
  })
})

describe('resolveLineUnitPrice', () => {
  const lv = (inclusive: number | null, exGst: number | null) => ({ inclusive, exGst })

  it('sub-variant wins when it has a positive inclusive', () => {
    const price = resolveLineUnitPrice(
      { subVariant: lv(200, 170), variant: lv(150, 120), product: lv(100, 80) },
      true
    )
    expect(price).toBe(200)
  })
  it('falls to variant when sub-variant empty/absent', () => {
    expect(resolveLineUnitPrice({ subVariant: lv(0, 0), variant: lv(150, 120), product: lv(100, 80) }, true)).toBe(150)
    expect(resolveLineUnitPrice({ variant: lv(150, 120), product: lv(100, 80) }, true)).toBe(150)
  })
  it('falls to product when higher levels empty', () => {
    expect(resolveLineUnitPrice({ subVariant: null, variant: lv(null, null), product: lv(100, 80) }, true)).toBe(100)
  })
  it('honours the GST flag at the winning level', () => {
    expect(resolveLineUnitPrice({ product: lv(118, 100) }, false)).toBe(100)
  })
})

describe('ownUnitPrice', () => {
  const p = (base_price: any, price_ex_gst: any, gst_percentage: any = 18) => ({ base_price, price_ex_gst, gst_percentage })

  it('is the inclusive price the page shows, and the ex-GST one for a store with GST off', () => {
    expect(ownUnitPrice(p('313050.00', '265296.61'), true)).toBe(313050)
    expect(ownUnitPrice(p('313050.00', '265296.61'), false)).toBe(265296.61)
    expect(ownUnitPrice(p(950, null), false)).toBe(950)
  })
  it('works a missing inclusive price out from the ex-GST one instead of going to zero', () => {
    expect(ownUnitPrice(p(0, '100.00'), true)).toBe(118)
    expect(ownUnitPrice(p(null, 100, 0), true)).toBe(100)
    expect(ownUnitPrice(p(null, 100, null), true)).toBe(100)
  })
})
