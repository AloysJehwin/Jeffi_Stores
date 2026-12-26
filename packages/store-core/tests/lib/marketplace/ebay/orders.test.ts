import { describe, it, expect, afterEach, vi } from 'vitest'
import { ebayClient } from '@/lib/marketplace/ebay/client'
import { normalizeEbayOrder, orderFilter, pollEbayOrders, shippable } from '@/lib/marketplace/ebay/orders'
import { buyerRef } from '@/lib/marketplace/ebay/notifications'
import { fakeEbay } from './fake-ebay'
import { deOrder, usOrder } from './samples'

afterEach(() => vi.unstubAllGlobals())

const inr = (rate: number) => ({ storeCurrency: 'INR', rate, storeCountry: 'IN' })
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
    expect(o.ebay.marketplaceFee).toBe(760.48)
    expect(o.ebay.shippable).toBe(true)
  })

  it('carries the IOSS number of an EUR order for the customs papers', () => {
    const o = normalizeEbayOrder(deOrder(), inr(90.5))!
    expect(o.ebay.foreign).toMatchObject({ currency: 'EUR', total: 38.45, ebayTax: 7.31 })
    expect(o.total).toBe(3479.73)
    expect(o.ebay.customs).toEqual([{ name: 'IOSS', value: 'IM2760000742' }])
    expect(o.ebay.site).toBe('EBAY_DE')
    expect(o.shipping).toEqual({ city: 'Berlin', state: null, postalCode: '10115', country: 'DE' })
  })

  it('keeps the full address for the label apart, and no buyer name in what is stored', () => {
    const o = normalizeEbayOrder(usOrder(), inr(84))!
    expect(o.ebay.shipTo).toMatchObject({ fullName: 'Pat Buyer', line1: '1 Market St', line2: 'Apt 5', country: 'US', phone: '4155550100' })
    expect(JSON.stringify(o.raw)).not.toMatch(/buyer_one|Pat Buyer|Market St/)
    expect(o.ebay.buyerRef).toBe(buyerRef('buyer_one'))
  })

  it('never ships unpaid, failed or fully refunded orders', () => {
    const unpaid = { paymentSummary: { payments: [{ paymentStatus: 'FAILED' }] } }
    for (const s of ['PENDING', 'FULLY_REFUNDED']) expect(shippable(usOrder({ orderPaymentStatus: s }))).toBe(false)
    expect(shippable(usOrder({ orderPaymentStatus: 'FAILED', ...unpaid }))).toBe(false)
    expect(shippable(usOrder({ orderPaymentStatus: 'PARTIALLY_REFUNDED' }))).toBe(true)
    expect(shippable(usOrder({ cancelStatus: { cancelState: 'CANCELED' } }))).toBe(false)
    // FAILED cancels nothing: a failed payment waits, a failed refund of a paid order stays a sale.
    expect(normalizeEbayOrder(usOrder({ orderPaymentStatus: 'FAILED', ...unpaid }), inr(84))!.status).toBe('created')
    expect(normalizeEbayOrder(usOrder({ orderPaymentStatus: 'FAILED' }), inr(84))!.status).toBe('accepted')
    expect(shippable(usOrder({ orderPaymentStatus: 'FAILED' }))).toBe(true)
    expect(normalizeEbayOrder(usOrder({ orderPaymentStatus: 'PENDING' }), inr(84))!.status).toBe('created')
    expect(normalizeEbayOrder(usOrder({ orderFulfillmentStatus: 'FULFILLED' }), inr(84))!.status).toBe('shipped')
  })

  it('refunded before sending cancels; partly sent keeps what left; one refunded line leaves the packing', () => {
    const lines = (o: any) => o.lines.map((l: any) => l.status)
    const two = (a: object, b: object) => ({ lineItems: [{ ...usOrder().lineItems[0], ...a }, { ...usOrder().lineItems[0], lineItemId: '10002', sku: 'B', ...b }] })
    const before = normalizeEbayOrder(usOrder({ orderPaymentStatus: 'FULLY_REFUNDED', orderFulfillmentStatus: 'NOT_STARTED' }), inr(84))!
    expect(before.status).toBe('cancelled')
    const partly = normalizeEbayOrder(usOrder({ orderPaymentStatus: 'FULLY_REFUNDED', orderFulfillmentStatus: 'IN_PROGRESS', ...two({ lineItemFulfillmentStatus: 'FULFILLED' }, { lineItemFulfillmentStatus: 'NOT_STARTED' }) }), inr(84))!
    expect([partly.status, lines(partly)]).toEqual(['shipped', ['shipped', 'cancelled']])
    const cost = usOrder().lineItems[0].lineItemCost
    const one = normalizeEbayOrder(usOrder({ orderPaymentStatus: 'PARTIALLY_REFUNDED', ...two({}, { refunds: [{ amount: cost }] }) }), inr(84))!
    expect([one.status, lines(one)]).toEqual(['accepted', ['accepted', 'cancelled']])
  })

  it('prices a discounted line after its discount, and a withdrawn cancel request clears the mark', () => {
    const li = usOrder().lineItems[0]
    const off = normalizeEbayOrder(usOrder({ lineItems: [{ ...li, quantity: 1, lineItemCost: { value: '40.00', currency: 'USD' }, discountedLineItemCost: { value: '30.00', currency: 'USD' } }] }), inr(1))!
    expect(off.lines[0].unitPrice).toBe(30)
    const promo = normalizeEbayOrder(usOrder({ lineItems: [{ ...li, quantity: 2, lineItemCost: { value: '40.00', currency: 'USD' }, appliedPromotions: [{ discountAmount: { value: '10.00', currency: 'USD' } }] }] }), inr(1))!
    expect(promo.lines[0].unitPrice).toBe(15)
    expect(normalizeEbayOrder(usOrder({ cancelStatus: { cancelState: 'NONE_REQUESTED', cancelRequests: [{ cancelRequestState: 'WITHDRAWN' }] } }), inr(1))!.buyerCancelRequested).toBe(false)
    expect(normalizeEbayOrder(usOrder({ cancelStatus: { cancelState: 'NONE_REQUESTED', cancelRequests: [] } }), inr(1))!.buyerCancelRequested).toBeNull()
  })

  it('a refund after sending is a return record with no pieces back and asks for a credit note', () => {
    const [l1, l2] = usOrder().lineItems
    const sent = normalizeEbayOrder(usOrder({ orderFulfillmentStatus: 'IN_PROGRESS', orderPaymentStatus: 'PARTIALLY_REFUNDED', lineItems: [{ ...l1, lineItemFulfillmentStatus: 'FULFILLED' }, l2],
      paymentSummary: { payments: [{ paymentStatus: 'PAID' }], refunds: [{ amount: { value: '10.00', currency: 'USD' }, refundStatus: 'REFUNDED' }, { amount: { value: '5.00', currency: 'USD' }, refundStatus: 'FAILED' }] } }), inr(84))!
    expect(sent.status).toBe('accepted')
    expect(sent.returnInfo).toMatchObject({ externalReturnId: 'REFUND-12-34567-89012', status: 'closed', lineIds: ['10001'], pieces: { '10001': 0 }, refundAmount: 840 })
    expect(sent.creditNote).toBe('refunded the buyer after sending')
    // Before sending a refund cancels instead: no return record.
    const before = normalizeEbayOrder(usOrder({ orderPaymentStatus: 'FULLY_REFUNDED', paymentSummary: { refunds: [{ amount: { value: '67.21', currency: 'USD' } }] } }), inr(84))!
    expect([before.status, before.returnInfo, before.creditNote]).toEqual(['cancelled', undefined, undefined])
  })

  it('keeps a line without a SKU, under a stand-in that matches nothing', () => {
    const [l1, l2] = usOrder().lineItems
    const o = normalizeEbayOrder(usOrder({ lineItems: [{ ...l1, sku: undefined, legacyItemId: '110000000009' }, l2] }), inr(84))!
    expect(o.lines.map(l => l.sku)).toEqual(['ebay-item-110000000009', l2.sku])
    expect(o.lines[0]).toMatchObject({ title: l1.title, quantity: 2 })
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
