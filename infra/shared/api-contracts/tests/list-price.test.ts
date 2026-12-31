import { describe, it, expect } from 'vitest'
import { discountFor, editedPrice, priceAfterDiscount, supplierPrice } from '../src/list-price'

describe('a supplier list price', () => {
  it('less the discount is the buying price, without tax', () => {
    expect(priceAfterDiscount(100, 40)).toBe(60)
    expect(priceAfterDiscount('1,250', '37.5%')).toBe(781.25)
    expect(priceAfterDiscount('0.4725', 42.5)).toBe(0.2717)
    expect(priceAfterDiscount(100, '')).toBe(100)
    for (const [list, off] of [['', 40], [0, 40], [100, 101], [100, -1], ['abc', 10]] as const) expect(priceAfterDiscount(list, off)).toBeNull()
  })

  it('gives the discount that leads to a price', () => {
    expect(discountFor(100, 60)).toBe(40)
    expect(discountFor(100, 0)).toBe(100)
    expect(discountFor(100, 120)).toBeNull()
    expect(discountFor(null, 60)).toBeNull()
  })

  it('is saved with the price worked out from it, whatever price was sent along', () => {
    expect(supplierPrice({ unit_cost: '999', gst_inclusive: true, list_price: '100', discount_pct: '40' })).toEqual({ unit_cost: 60, gst_inclusive: false, list_price: 100, discount_pct: 40 })
    expect(supplierPrice({ unit_cost: '70.8', gst_inclusive: true, list_price: '', discount_pct: '40' })).toEqual({ unit_cost: 70.8, gst_inclusive: true, list_price: null, discount_pct: null })
    for (const bad of [{ unit_cost: '' }, { unit_cost: 'abc' }, { unit_cost: -1 }, { unit_cost: 5, list_price: 'abc' }, { list_price: 100, discount_pct: 140 }]) expect(supplierPrice(bad)).toBeNull()
  })
})

describe('an edit of a saved price', () => {
  const cur = { unit_cost: '60.00', gst_inclusive: false, list_price: '100.0000', discount_pct: '40.0000' }

  it('follows a new list price or discount', () => {
    expect(editedPrice(cur, { discount_pct: 45 })).toMatchObject({ unit_cost: 55, list_price: 100, discount_pct: 45 })
    expect(editedPrice(cur, { list_price: 110 })).toMatchObject({ unit_cost: 66, list_price: 110, discount_pct: 40 })
    expect(editedPrice(cur, { unit_cost: 12, list_price: 100, discount_pct: 45 })).toMatchObject({ unit_cost: 55 })
  })

  it('keeps the list price under a price typed alone and changes the discount', () => {
    expect(editedPrice(cur, { unit_cost: 58 })).toMatchObject({ unit_cost: 58, list_price: 100, discount_pct: 42 })
    expect(editedPrice(cur, { unit_cost: 58, list_price: 100, discount_pct: 40 })).toMatchObject({ unit_cost: 58, discount_pct: 42 })
    expect(editedPrice(cur, {})).toMatchObject({ unit_cost: 60, list_price: 100, discount_pct: 40 })
  })

  it('lets go of the list price when it is cleared, when the price is dearer, or has tax in it', () => {
    expect(editedPrice(cur, { list_price: '', unit_cost: 60 })).toEqual({ unit_cost: 60, gst_inclusive: false, list_price: null, discount_pct: null })
    expect(editedPrice(cur, { unit_cost: 120 })).toEqual({ unit_cost: 120, gst_inclusive: false, list_price: null, discount_pct: null })
    expect(editedPrice(cur, { unit_cost: 70.8, gst_inclusive: true })).toEqual({ unit_cost: 70.8, gst_inclusive: true, list_price: null, discount_pct: null })
  })
})
