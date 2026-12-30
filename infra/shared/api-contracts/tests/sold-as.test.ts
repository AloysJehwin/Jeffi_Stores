import { describe, it, expect } from 'vitest'
import { asSold, packNote, perPack, type SoldAs, type SoldPack } from '../src/sold-as'

const BOX: SoldPack = { unit: 'box', display_label: null, dimension: 'count', factor: 10, min_qty: 1, qty_step: 1 }
const sold = (over: Partial<SoldAs> = {}): SoldAs => ({ price: 23.6, price_ex_gst: 20, shown: 23.6, mrp: 30, prior_price: null, pack: BOX, ...over })
const row = { id: 'p', has_variants: false, base_price: '23.60', price_ex_gst: '20.00', mrp: '30.00', variant_min_price: null, variant_min_mrp: null }

describe('asSold', () => {
  it('a product sold only by the box has one box’s prices and names the box', () => {
    expect(asSold({ ...row, sold_as: sold() })).toEqual({ ...row, base_price: 236, price_ex_gst: 200, mrp: 300, variant_min_mrp: 300, pack: BOX })
  })

  it('with options: the cheapest that can be bought, never the piece nobody sells', () => {
    const options = { ...row, has_variants: true, base_price: '0.00', price_ex_gst: null, mrp: null, variant_min_price: '10.00', variant_min_mrp: '12.00' }
    const pair = { ...BOX, unit: 'pair', factor: 2 }
    expect(asSold({ ...options, sold_as: sold({ price: 30, price_ex_gst: 25.42, shown: 30, mrp: 35, pack: pair }) })).toEqual({
      ...options,
      variant_min_price: 60,
      mrp: 70,
      variant_min_mrp: 70,
      pack: pair,
    })
    // The cheapest of what is sold is a single piece of another option.
    expect(asSold({ ...options, sold_as: sold({ price: 50, shown: 50, mrp: null, pack: null }) })).toMatchObject({ variant_min_price: 50, mrp: null })
  })

  it('with options by the piece: the MRP is that of the cheapest one, never the one left on the product', () => {
    const options = { ...row, has_variants: true, mrp: '900.00', variant_min_price: '100.00', sold_as: null }
    expect(asSold({ ...options, variant_min_mrp: '120.00' })).toMatchObject({ variant_min_price: '100.00', mrp: '120.00' })
    expect(asSold({ ...options, variant_min_mrp: null })).toMatchObject({ mrp: null, variant_min_mrp: null })
    // Another option is sold by the box, which costs more.
    const piece = sold({ price: 100, price_ex_gst: 84.75, shown: 100, mrp: 120, pack: null })
    expect(asSold({ ...options, variant_min_mrp: '120.00', sold_as: piece })).toMatchObject({ variant_min_price: '100.00', mrp: '120.00' })
    // None of them has a price: the card says the product's own, with its MRP.
    expect(asSold({ ...options, variant_min_price: null, variant_min_mrp: null })).toMatchObject({ base_price: '23.60', mrp: '900.00' })
  })

  it('shows the price without GST where the store does', () => {
    const options = { ...row, has_variants: true, variant_min_price: '20.00' }
    expect(asSold({ ...options, sold_as: sold({ shown: 20 }) })).toMatchObject({ variant_min_price: 200 })
  })

  it('the lowest price of the 30 days before is the pack’s too', () => {
    const prior = { price: 24, priceExGst: 20.34, since: null }
    expect(asSold({ ...row, prior_price: null, sold_as: sold({ prior_price: prior }) }).prior_price).toEqual({ price: 240, priceExGst: 203.4, since: null })
  })

  it('leaves every other row as it is, and a second pass changes nothing', () => {
    expect(asSold(row)).toBe(row)
    expect(asSold({ ...row, sold_as: null })).toEqual(row)
    expect(asSold({ ...row, sold_as: sold({ pack: null }) })).toEqual(row)
    const once = asSold({ ...row, sold_as: sold() })
    expect(asSold(once)).toEqual(once)
    expect(asSold(null)).toBeNull()
  })

  it('adds no column the row did not have', () => {
    expect(asSold({ id: 'p', has_variants: false, base_price: '23.60', sold_as: sold() })).toEqual({ id: 'p', has_variants: false, base_price: 236, pack: BOX })
  })
})

describe('the words for a pack', () => {
  const plain = (unit: string | null | undefined) => unit ?? ''
  const number = (n: number, digits: number) => String(Number(n.toFixed(digits)))
  const min = (value: string) => `Min: ${value}`

  it('says the pack behind its price, and nothing behind a piece’s', () => {
    expect(perPack('₹236.00', BOX, plain)).toBe('₹236.00 / box')
    expect(perPack('₹236.00', { ...BOX, display_label: 'Box of 10' }, plain)).toBe('₹236.00 / Box of 10')
    expect(perPack('₹23.60', null, plain)).toBe('₹23.60')
  })

  it('says what the pack holds, and the least quantity when it is more than one', () => {
    expect(packNote(BOX, plain, number, min)).toBe('1 box = 10 pc')
    expect(packNote({ ...BOX, unit: 'pack', factor: 4, min_qty: 5 }, plain, number, min)).toBe('1 pack = 4 pc · Min: 5')
    expect(packNote({ ...BOX, unit: 'sheet', dimension: 'area', factor: 2.5 }, plain, number, min)).toBe('1 sheet = 2.5 m²')
  })

  it('takes the shop’s own word for the pack and for what is in it', () => {
    const german = (unit: string | null | undefined) => ({ box: 'Karton', pc: 'Stück' })[unit ?? ''] ?? unit ?? ''
    expect(perPack('236,00 €', BOX, german)).toBe('236,00 € / Karton')
    expect(packNote(BOX, german, number, min)).toBe('1 Karton = 10 Stück')
  })
})
