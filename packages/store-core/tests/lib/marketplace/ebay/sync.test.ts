import { describe, it, expect, afterEach, vi } from 'vitest'
import { ebayClient } from '@/lib/marketplace/ebay/client'
import { planPriceStock, productInput, sendPriceStock } from '@/lib/marketplace/ebay/sync'
import { fakeEbay } from './fake-ebay'

afterEach(() => vi.unstubAllGlobals())

const unit = (over: Record<string, unknown> = {}) => ({
  productId: 'p1', variantId: 'v1', subVariantId: null, ourSku: 'SHIRT-BLUE-L', name: 'Linen shirt', size: 'L', colour: 'Blue', brand: 'Halo',
  description: 'A linen shirt.', shortDescription: null, hsn: '62052000', gtin: '4006381333931', price: 1999, quantity: 7,
  weightGrams: 300, lengthCm: 30, breadthCm: 20, heightCm: 3, attributes: { material: 'Linen' }, images: ['https://cdn.example.com/a.jpg'], countryOfOrigin: 'IN',
  ...over,
}) as any

const rows = [
  { ourSku: 'SHIRT-BLUE-L', site: 'EBAY_US', ebaySku: 'SHIRTBLUELUS', offerId: 'OF1' },
  { ourSku: 'SHIRT-BLUE-M', site: 'EBAY_US', ebaySku: 'SHIRTBLUEMUS', offerId: 'OF2' },
  { ourSku: 'SHIRT-BLUE-S', site: 'EBAY_US', ebaySku: 'SHIRTBLUESUS', offerId: 'OF3' },
  { ourSku: 'SHIRT-BLUE-L', site: 'EBAY_DE', ebaySku: 'SHIRTBLUELDE', offerId: 'OF4' },
  { ourSku: 'SHIRT-RED-L', site: 'EBAY_US', ebaySku: 'SHIRTREDLUS', offerId: null },
]

describe('eBay price and stock run', () => {
  it('makes one product with its options for eBay', () => {
    const p = productInput([unit(), unit({ variantId: 'v2', ourSku: 'SHIRT-BLUE-M', size: 'M', images: ['https://cdn.example.com/b.jpg'] })], () => ({ value: 26.99, currency: 'USD' }))
    expect(p.options.map(o => [o.ourSku, o.aspects])).toEqual([['SHIRT-BLUE-L', { Size: 'L', Color: 'Blue' }], ['SHIRT-BLUE-M', { Size: 'M', Color: 'Blue' }]])
    expect(p).toMatchObject({ title: 'Linen shirt', hsCode: '62052000', originCountry: 'IN', weightKg: 0.3, dimsCm: { length: 30, width: 20, height: 3 } })
    expect(p.imageUrls).toHaveLength(2)
    expect(productInput([unit({ variantId: null })], () => ({ value: 1, currency: 'USD' })).options[0].aspects).toEqual({})
  })

  it('prices each option for its site, lets a typed price win and puts what the store no longer lists to 0', () => {
    const plan = planPriceStock({
      units: [unit(), unit({ variantId: 'v2', ourSku: 'SHIRT-BLUE-M', quantity: 2 }), unit({ variantId: 'v3', ourSku: 'SHIRT-BLUE-S', price: null })],
      rows, site: 'EBAY_US', currency: 'USD', rate: 84.12, rule: { percent: 12, ending: '.99' },
      typed: new Map([['SHIRT-BLUE-M', 21.5]]),
      gate: (_p, v) => v !== 'v3',
    })
    expect(plan.rows).toEqual([
      { ebaySku: 'SHIRTBLUELUS', offerId: 'OF1', quantity: 7, price: { value: 26.99, currency: 'USD' } },
      { ebaySku: 'SHIRTBLUEMUS', offerId: 'OF2', quantity: 2, price: { value: 21.5, currency: 'USD' } },
      { ebaySku: 'SHIRTBLUESUS', offerId: 'OF3', quantity: 0 },
    ])
    expect(plan.held).toEqual([])
  })

  it('sends stock alone without a rate, and only what changed since eBay last took it', () => {
    const plan = planPriceStock({
      units: [unit(), unit({ variantId: 'v2', ourSku: 'SHIRT-BLUE-M', quantity: 2 })],
      rows, site: 'EBAY_US', currency: 'USD', rate: null, gate: () => true,
      lastSent: new Map([['OF2', { quantity: 2, price: null }]]),
    })
    expect(plan.rows).toEqual([
      { ebaySku: 'SHIRTBLUELUS', offerId: 'OF1', quantity: 7, price: null },
      { ebaySku: 'SHIRTBLUESUS', offerId: 'OF3', quantity: 0 },
    ])
    expect(plan.held.map(h => h.ourSku)).toEqual(['SHIRT-BLUE-L', 'SHIRT-BLUE-M'])
  })

  it('keeps only what eBay took', async () => {
    fakeEbay().on('POST', '/sell/inventory/v1/bulk_update_price_quantity', c => ({
      responses: c.body.requests.map((r: any) => (r.sku === 'SHIRTBLUEMUS' ? { statusCode: 400, sku: r.sku, errors: [{ errorId: 25001, message: 'System error' }] } : { statusCode: 200, sku: r.sku })),
    }))
    const client = ebayClient({ env: 'production', getToken: async () => 'tok', paceKey: 's', perSecond: 0, retryDelays: [] })
    const taken = vi.fn(async () => {})
    const res = await sendPriceStock(client, [
      { ebaySku: 'SHIRTBLUELUS', offerId: 'OF1', quantity: 7 },
      { ebaySku: 'SHIRTBLUEMUS', offerId: 'OF2', quantity: 2 },
    ], taken)
    expect(res.map(r => r.ok)).toEqual([true, false])
    expect(taken).toHaveBeenCalledWith([{ ebaySku: 'SHIRTBLUELUS', offerId: 'OF1', quantity: 7 }])
    expect(await sendPriceStock(client, [], taken)).toEqual([])
  })
})
