import { describe, it, expect } from 'vitest'
import { asSmallestBuy, smallestAmount } from '@/lib/catalog/smallest-buy'
import { smallestBuyPrice } from '@/lib/catalog/sub-option-on-offer'

const unit = (name: string, factor: number, o: Record<string, unknown> = {}) => ({ unit: name, factor, dimension: 'count', min_qty: 1, qty_step: 1, ...o })
const box = unit('box', '10.000000' as any, { is_base: true })
const nail = { base_price: '23.60', price_ex_gst: '20.00', mrp: '30.00', cost_price: '12.50', product_units: [] as unknown[] }

describe('smallestAmount', () => {
  it('is one of the default unit, which the product page sells; one piece without units', () => {
    expect(smallestAmount([])).toEqual({ pieces: 1, weighs: 1 })
    expect(smallestAmount([{ ...box, is_base: false }, unit('pc', 1)])).toEqual({ pieces: 1, weighs: 1 })
    expect(smallestAmount([box, unit('pc', 1)])).toEqual({ pieces: 10, weighs: 10 })
    expect(smallestAmount([unit('case', 100, { is_base: true }), { ...box, is_base: false }])).toEqual({ pieces: 100, weighs: 100 })
  })

  it('is as many as the least quantity and whole steps ask', () => {
    expect(smallestAmount([unit('pack', 4, { min_qty: '5.000' })])).toEqual({ pieces: 20, weighs: 20 })
    expect(smallestAmount([unit('pc', 1, { min_qty: 1, qty_step: 10 })])).toEqual({ pieces: 10, weighs: 10 })
    // The page sells single screws from fifty up, not the box of ten beside them.
    expect(smallestAmount([unit('pc', 1, { min_qty: 50, is_base: true }), { ...box, is_base: false }])).toEqual({ pieces: 50, weighs: 50 })
  })

  it('counts metres in the price, but a roll weighs once', () => {
    expect(smallestAmount([unit('roll', 90, { dimension: 'length' })])).toEqual({ pieces: 90, weighs: 1 })
    expect(smallestAmount([unit('m', 1, { dimension: 'length', min_qty: 0.5, qty_step: 0.5 })])).toEqual({ pieces: 1, weighs: 1 })
  })

  it('goes by the units of the option', () => {
    const units = [box, unit('pair', 2, { variant_id: 'v1' })]
    expect(smallestAmount(units, 'v1').pieces).toBe(2)
    expect(smallestAmount(units, 'v2').pieces).toBe(10)
  })
})

describe('asSmallestBuy', () => {
  it('leaves what is sold by the piece as it is', () => {
    const plain = { ...nail, prior_prices: {} }
    expect(asSmallestBuy(plain)).toBe(plain)
    const options = { ...nail, has_variants: true, product_variants: [{ id: 'v1', price: '5.00', sub_variants: [] }] }
    expect(asSmallestBuy(options)).toBe(options)
  })

  it('gives a box the price, MRP, cost and 30-day price of ten', () => {
    const prior_prices = { ':': { price: 24, priceExGst: 20.34, since: null } }
    expect(asSmallestBuy({ ...nail, product_units: [box], prior_prices })).toMatchObject({
      base_price: 236, price_ex_gst: 200, mrp: 300, cost_price: 125, weighs: 10, prior_prices: { ':': { price: 240, priceExGst: 203.4, since: null } },
    })
  })

  it('gives an option its own amount, with the MRP and cost it takes from the product', () => {
    const product = {
      ...nail, has_variants: true, product_units: [box, unit('pair', 2, { variant_id: 'v2' })],
      product_variants: [{ id: 'v1', price: '1.00', mrp: null, cost_price: '0' }, { id: 'v2', price: '3.00', mrp: '4.00', cost_price: '2.00' }],
    }
    const [v1, v2] = asSmallestBuy(product).product_variants as any[]
    expect(v1).toMatchObject({ price: 10, mrp: 300, cost_price: 125, weighs: 10 })
    expect(v2).toMatchObject({ price: 6, mrp: 8, cost_price: 4, weighs: 2 })
  })

  it('takes the cheapest sub-option, with its own 30-day price, or none when none is known', () => {
    const product = (prior_prices: Record<string, unknown>) => ({
      ...nail, has_variants: true, prior_prices,
      product_units: [unit('five', 5, { variant_id: 'v1', sub_variant_id: 's1' }), unit('three', 3, { variant_id: 'v1', sub_variant_id: 's2' })],
      product_variants: [{ id: 'v1', price: '1.00', weight_grams: 40, sub_variants: [{ id: 's1', price: 12 }, { id: 's2', price: 15, weight_grams: 70 }] }],
    })
    const known = { 'v1:': { price: 2, priceExGst: null, since: null }, 'v1:s2': { price: 16, priceExGst: null, since: null } }
    const out: any = asSmallestBuy(product(known))
    expect(out.product_variants[0]).toMatchObject({ price: 45, weight_grams: 70, weighs: 3 })
    expect(out.prior_prices['v1:'].price).toBe(48)
    expect((asSmallestBuy(product({ 'v1:': known['v1:'] })) as any).prior_prices).toEqual({})
  })
})

describe('smallestBuyPrice', () => {
  it('is the cheapest option at its own amount, on the basis the shop shows', () => {
    const product = {
      ...nail, has_variants: true, product_units: [unit('dozen', 12, { variant_id: 'v1' })],
      product_variants: [{ id: 'v1', price: '23.60', price_ex_gst: '20.00' }, { id: 'v2', price: '50.00', price_ex_gst: '42.37' }],
    }
    expect([smallestBuyPrice(product, true), smallestBuyPrice(product, false)]).toEqual([50, 42.37])
    expect([smallestBuyPrice({ ...nail, product_units: [box] }, true), smallestBuyPrice({ ...nail, product_units: [box] }, false)]).toEqual([236, 200])
    expect(smallestBuyPrice({ ...nail, has_variants: true, product_variants: [] }, true)).toBe(23.6)
  })

  it('is not that of an option or a size that is sold out, unless all are', () => {
    const [IN, OUT] = ['In Stock', 'Out of Stock']
    const shirt = (blue: string, red: string, sizes: unknown[] = []) =>
      smallestBuyPrice({
        ...nail, has_variants: true,
        product_variants: [{ id: 'blue', price: '40.00', stock_status: blue, sub_variants: sizes }, { id: 'red', price: '60.00', stock_status: red }],
      }, true)
    expect([shirt(IN, IN), shirt(OUT, IN), shirt(OUT, OUT)]).toEqual([40, 60, 40])
    const sizes = (medium: string) => [{ id: 's', price: 40, stock_status: OUT }, { id: 'm', price: 50, stock_status: medium }]
    expect([shirt(IN, IN, sizes(IN)), shirt(IN, IN, sizes(OUT)), shirt(IN, OUT, sizes(OUT))]).toEqual([50, 60, 40])
  })

  it('is the product\'s own for an option without one, by the pack too', () => {
    const product = { ...nail, has_variants: true, product_variants: [{ id: 'v1', price: null, price_ex_gst: null }, { id: 'v2', price: '300.00', price_ex_gst: '254.24' }] }
    expect([smallestBuyPrice(product, true), smallestBuyPrice(product, false)]).toEqual([23.6, 20])
    expect(smallestBuyPrice({ ...product, product_units: [unit('box', 10, { variant_id: 'v1' })] }, true)).toBe(236)
  })
})
