import { describe, it, expect, afterEach, vi } from 'vitest'
import { ebayClient } from '@/lib/marketplace/ebay/client'
import { exportTypeFor, normalizeEbayOrder, orderFilter, pollEbayOrders, shippable } from '@/lib/marketplace/ebay/orders'
import { buyerRef } from '@/lib/marketplace/ebay/notifications'
import { fakeEbay } from './fake-ebay'
import { deOrder, usOrder } from './samples'

afterEach(() => vi.unstubAllGlobals())

const inr = (rate: number, lutOnFile = true) => ({ storeCurrency: 'INR', rate, storeCountry: 'IN', lutOnFile })
const client = () => ebayClient({ env: 'production', getToken: async () => 'tok', paceKey: 'store-1', perSecond: 0, retryDelays: [] })

describe('eBay orders', () => {
  it('keeps a USD order in the store currency with the original beside it, eBay\'s tax shown and not counted', () => {
    const o = normalizeEbayOrder(usOrder(), inr(84.1234))!
    expect(o.ebay.foreign).toEqual({ currency: 'USD', subtotal: 49.8, shipping: 12, total: 61.8, ebayTax: 5.41 })
    expect(o.currency).toBe('INR')
    expect(o.total).toBe(5198.83)
    expect(o.ebay.ebayTaxStore).toBe(455.11)
    expect(o.ebay.rate).toBe(84.1234)
    expect(o.lines.map(l => [l.sku, l.quantity, l.unitPrice, l.size, l.colour])).toEqual([
      ['SHIRTBLUEL', 2, 1674.06, 'L', 'Blue'],
      ['MUG01', 1, 841.23, null, null],
    ])
    expect(o.status).toBe('accepted')
    expect(o.logistics).toBe('self')
    expect(o.dispatchBy).toBe('2026-12-23T07:59:59.000Z')
    expect(o.ebay.exportType).toBe('lut')
    expect(o.ebay.marketplaceFee).toBe(760.48)
    expect(o.ebay.shippable).toBe(true)
  })

  it('carries the IOSS number of an EUR order for the customs papers', () => {
    const o = normalizeEbayOrder(deOrder(), inr(90.5, false))!
    expect(o.ebay.foreign).toMatchObject({ currency: 'EUR', total: 38.45, ebayTax: 7.31 })
    expect(o.total).toBe(3479.73)
    expect(o.ebay.customs).toEqual([{ name: 'IOSS', value: 'IM2760000742' }])
    expect(o.ebay.site).toBe('EBAY_DE')
    expect(o.ebay.exportType).toBe('igst')
    expect(o.shipping).toEqual({ city: 'Berlin', state: null, postalCode: '10115', country: 'DE' })
  })

  it('keeps the full address for the label apart, and no buyer name in what is stored', () => {
    const o = normalizeEbayOrder(usOrder(), inr(84))!
    expect(o.ebay.shipTo).toMatchObject({ fullName: 'Pat Buyer', line1: '1 Market St', line2: 'Apt 5', country: 'US', phone: '4155550100' })
    expect(JSON.stringify(o.raw)).not.toMatch(/buyer_one|Pat Buyer|Market St/)
    expect(o.ebay.buyerRef).toBe(buyerRef('buyer_one'))
  })

  it('never ships unpaid, failed or fully refunded orders', () => {
    for (const s of ['PENDING', 'FAILED', 'FULLY_REFUNDED']) expect(shippable(usOrder({ orderPaymentStatus: s }))).toBe(false)
    expect(shippable(usOrder({ orderPaymentStatus: 'PARTIALLY_REFUNDED' }))).toBe(true)
    expect(shippable(usOrder({ cancelStatus: { cancelState: 'CANCELED' } }))).toBe(false)
    expect(normalizeEbayOrder(usOrder({ orderPaymentStatus: 'FAILED' }), inr(84))!.status).toBe('cancelled')
    expect(normalizeEbayOrder(usOrder({ orderPaymentStatus: 'PENDING' }), inr(84))!.status).toBe('created')
    expect(normalizeEbayOrder(usOrder({ orderFulfillmentStatus: 'FULFILLED' }), inr(84))!.status).toBe('shipped')
  })

  it('an export only for an Indian store selling abroad', () => {
    expect(exportTypeFor('IN', 'US', true)).toBe('lut')
    expect(exportTypeFor('IN', 'US', false)).toBe('igst')
    expect(exportTypeFor('IN', 'IN', false)).toBeNull()
    expect(exportTypeFor('DE', 'US', false)).toBeNull()
  })

  it('polls what changed since last time; the same order twice is one event, a change is a new one', async () => {
    const fake = fakeEbay()
    let round = 0
    fake.on('GET', '/sell/fulfillment/v1/order', () => {
      round++
      const changed = round === 2 ? [usOrder({ lastModifiedDate: '2026-12-22T10:00:00.000Z', orderFulfillmentStatus: 'FULFILLED' })] : [usOrder()]
      return { href: '', total: 2, limit: 200, offset: 0, orders: [...changed, deOrder()] }
    })
    const first = await pollEbayOrders(client(), new Date('2026-12-20T00:00:00.000Z'))
    const again = await pollEbayOrders(client(), new Date('2026-12-20T00:00:00.000Z'))
    expect(first.map(e => e.externalOrderId)).toEqual(['12-34567-89012', '23-45678-90123'])
    expect(again[1].key).toBe(first[1].key)
    expect(again[0].key).not.toBe(first[0].key)
    expect(again[0].occurredAt).toBe('2026-12-22T10:00:00.000Z')
    expect(JSON.stringify(first)).not.toMatch(/buyer_one|Pat Buyer|Market St|pat@example/)
    const call = fake.calls[0]
    expect(call.url.searchParams.get('filter')).toBe(orderFilter(new Date('2026-12-20T00:00:00.000Z')))
    expect(call.url.searchParams.get('fieldGroups')).toBe('TAX_BREAKDOWN')
    expect(call.headers.authorization).toBe('Bearer tok')
  })

  it('reads further pages until eBay has given them all', async () => {
    const fake = fakeEbay()
    fake.on('GET', '/sell/fulfillment/v1/order', c => {
      const offset = Number(c.url.searchParams.get('offset'))
      const n = offset === 0 ? 200 : 3
      return { total: 203, orders: Array.from({ length: n }, (_, i) => usOrder({ orderId: `O-${offset + i}` })) }
    })
    const events = await pollEbayOrders(client(), new Date('2026-12-01T00:00:00Z'))
    expect(events).toHaveLength(203)
    expect(fake.calls.map(c => c.url.searchParams.get('offset'))).toEqual(['0', '200'])
  })
})
