import { describe, it, expect } from 'vitest'
import { priceMsgs, type PriceSet } from '@/lib/catalog/product-validation'
import { msgEnglish, productScope } from '@/lib/catalog/product-msg'
import { INDIA_REGION } from '@/lib/region/store-region'
import { storePriceMsg } from '@admin/app/(admin)/admin/products/_lib/price-msgs'

const GERMANY = { isIndia: false, currency: 'EUR' }
const msgs = (p: PriceSet, region: { isIndia: boolean; currency: string }) =>
  priceMsgs(productScope.pricing(), p, { currency: region.currency }).flatMap(m => storePriceMsg(m, region))

describe('storePriceMsg', () => {
  it("leaves an Indian store's messages as they were", () => {
    const p = { price: 150, mrp: 120, priceExGst: 127.12, mrpExGst: 101.69 }
    expect(msgs(p, INDIA_REGION)).toEqual(priceMsgs(productScope.pricing(), p))
    expect(msgs(p, INDIA_REGION).map(msgEnglish)).toEqual([
      'Pricing: selling price (₹150) cannot be higher than MRP (₹120).',
      'Pricing: selling price ex. GST (₹127.12) cannot be higher than MRP ex. GST (₹101.69).',
    ])
  })

  it('words the MRP check abroad once, with the list price in the store currency', () => {
    const out = msgs({ price: 150, mrp: 120, priceExGst: 150, mrpExGst: 120 }, GERMANY)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ key: 'productValidation.price.aboveListPrice', values: { price: '€150.00', mrp: '€120.00' } })
    expect(msgEnglish(out[0])).toBe('Pricing: selling price (€150.00) cannot be higher than the list price (€120.00).')
  })

  it('names the list price abroad and says nothing of the ex-GST copies', () => {
    const out = msgs({ mrp: -1, priceExGst: 'x', cost: -2 }, GERMANY)
    expect(out.map(m => m.key)).toEqual(['productValidation.price.negativeListPrice', 'productValidation.price.negative'])
    expect(out.map(msgEnglish)).toEqual(['Pricing: list price cannot be negative.', 'Pricing: cost price cannot be negative.'])
  })
})
