import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { clearTokenCache } from '@/lib/marketplace/http'
import { ebayAdapter } from '@/lib/marketplace/ebay/adapter'
import { ebayClient } from '@/lib/marketplace/ebay/client'
import { changedOnly, parsePriceRules, pushPriceQuantity, roundToEnding, sitePrice } from '@/lib/marketplace/ebay/pricing'
import type { SkuRow } from '@/lib/marketplace/ebay/listing'
import { connectedFields, fakeEbay, withTokens } from './fake-ebay'

beforeEach(() => clearTokenCache())
afterEach(() => vi.unstubAllGlobals())

const client = () => ebayClient({ env: 'production', getToken: async () => 'tok', paceKey: 's', perSecond: 0, retryDelays: [] })
const ok = (c: any) => ({ responses: c.body.requests.flatMap((r: any) => r.offers.map((o: any) => ({ statusCode: 200, sku: r.sku, offerId: o.offerId }))) })

describe('eBay prices per site', () => {
  it('rounds up to the wanted ending, to the cent', () => {
    expect(roundToEnding(24.31, '.99')).toBe(24.99)
    expect(roundToEnding(24.31, '.95')).toBe(24.95)
    expect(roundToEnding(24.97, '.95')).toBe(25.95)
    expect(roundToEnding(24.31, '.00')).toBe(25)
    expect(roundToEnding(25, '.00')).toBe(25)
    expect(roundToEnding(24.305, 'none')).toBe(24.31)
  })

  it('converts at the day\'s rate, adds the site\'s percentage; a typed price wins', () => {
    // ₹1,999 at 84.12 a dollar plus 12% = 26.6145… → 26.99
    expect(sitePrice({ storePrice: 1999, rate: 84.12, rule: { percent: 12, ending: '.99' } })).toBe(26.99)
    expect(sitePrice({ storePrice: 1999, rate: 90.5, rule: { percent: 0, ending: 'none' } })).toBe(22.09)
    expect(sitePrice({ storePrice: 1999, rate: 84.12, rule: { percent: 12, ending: '.99' }, typed: 29.5 })).toBe(29.5)
    expect(() => sitePrice({ storePrice: 10, rate: 0 })).toThrow(/no exchange rate/)
    expect(parsePriceRules('{"EBAY_US":{"percent":12,"ending":".99"},"EBAY_DE":{"percent":"x","ending":"?"}}')).toEqual({ EBAY_US: { percent: 12, ending: '.99' }, EBAY_DE: { percent: 0, ending: 'none' } })
    expect(parsePriceRules('not json')).toEqual({})
  })
})

describe('eBay stock and price', () => {
  it('sends stock and price in bulk, item and offer quantity both', async () => {
    const fake = fakeEbay().on('POST', '/sell/inventory/v1/bulk_update_price_quantity', ok)
    const r = await pushPriceQuantity(client(), [
      { ebaySku: 'SHIRTBLUELUS', offerId: 'OF1', quantity: 9, price: { value: 26.99, currency: 'USD' } },
      { ebaySku: 'SHIRTBLUEMUS', offerId: 'OF2', quantity: 0 },
    ])
    expect(r).toEqual([{ ebaySku: 'SHIRTBLUELUS', ok: true }, { ebaySku: 'SHIRTBLUEMUS', ok: true }])
    expect(fake.calls[0].body.requests[0]).toEqual({ sku: 'SHIRTBLUELUS', shipToLocationAvailability: { quantity: 9 }, offers: [{ offerId: 'OF1', availableQuantity: 9, price: { value: '26.99', currency: 'USD' } }] })
  })

  it('goes one by one when eBay refuses the bulk, and says what a row lacks', async () => {
    const fake = fakeEbay().on('POST', '/sell/inventory/v1/bulk_update_price_quantity', c => {
      if (c.body.requests.length > 1) return { status: 400, body: { errors: [{ errorId: 25001, message: 'Only one SKU per request is allowed' }] } }
      const r = c.body.requests[0]
      if (r.sku === 'B') return { status: 207, body: { responses: [{ statusCode: 400, sku: 'B', offerId: 'O2', errors: [{ errorId: 25713, message: 'Offer not available' }] }] } }
      return ok(c)
    })
    const r = await pushPriceQuantity(client(), [
      { ebaySku: 'A', offerId: 'O1', quantity: 1 },
      { ebaySku: 'B', offerId: 'O2', quantity: 2 },
    ])
    expect(fake.calls).toHaveLength(3)
    expect(r).toEqual([{ ebaySku: 'A', ok: true }, { ebaySku: 'B', ok: false, error: 'The offer no longer exists at eBay. It will be created again.' }])
  })

  it('only what changed since it was last sent', () => {
    const rows = [
      { ebaySku: 'A', offerId: 'O1', quantity: 3, price: { value: 10, currency: 'USD' } },
      { ebaySku: 'B', offerId: 'O2', quantity: 4 },
    ]
    const sent = new Map([['O1', { quantity: 3, price: 10 }], ['O2', { quantity: 5 }]])
    expect(changedOnly(rows, sent).map(r => r.ebaySku)).toEqual(['B'])
  })

  it('after a sale the new stock goes to every site the SKU is listed on', async () => {
    const fake = withTokens(fakeEbay()).on('POST', '/sell/inventory/v1/bulk_update_price_quantity', ok)
    const table: SkuRow[] = [
      { ourSku: 'SHIRT-BLUE-L', site: 'EBAY_US', ebaySku: 'SHIRTBLUELUS', offerId: 'OF1' },
      { ourSku: 'SHIRT-BLUE-L', site: 'EBAY_DE', ebaySku: 'SHIRTBLUELDE', offerId: 'OF3' },
    ]
    const a = ebayAdapter({ mode: 'live', fields: connectedFields() }, { perSecond: 0, retryDelays: [], skuRows: async skus => table.filter(r => skus.includes(r.ourSku)) })
    const r = await a.pushInventory([{ sku: 'SHIRT-BLUE-L', quantity: 10 }, { sku: 'NOT-LISTED', quantity: 4 }])
    expect(r).toEqual([{ sku: 'SHIRT-BLUE-L', ok: true }, { sku: 'NOT-LISTED', ok: false, error: 'This product is not listed on eBay yet.' }])
    const sent = fake.callsTo('POST', '/sell/inventory/v1/bulk_update_price_quantity')[0].body.requests
    expect(sent.map((x: any) => [x.sku, x.shipToLocationAvailability.quantity, x.offers[0].availableQuantity])).toEqual([
      ['SHIRTBLUELUS', 10, 10],
      ['SHIRTBLUELDE', 10, 10],
    ])
  })
})
