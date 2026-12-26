import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { clearTokenCache } from '@/lib/marketplace/http'
import { ebayAdapter } from '@/lib/marketplace/ebay/adapter'
import { ebayCarrierCode, ebayTrackingNumber } from '@/lib/marketplace/ebay/shipping'
import { connectedFields, fakeEbay, withTokens, type FakeEbay } from './fake-ebay'
import { usOrder } from './samples'

beforeEach(() => clearTokenCache())
afterEach(() => vi.unstubAllGlobals())

const adapter = () => ebayAdapter({ mode: 'live', fields: connectedFields() }, { perSecond: 0, retryDelays: [] })

function withOrder(fake: FakeEbay, order = usOrder()) {
  const parcels: any[] = []
  fake
    .on('GET', `/sell/fulfillment/v1/order/${order.orderId}`, () => order)
    .on('GET', `/sell/fulfillment/v1/order/${order.orderId}/shipping_fulfillment`, () => ({ total: parcels.length, fulfillments: parcels }))
    .on('POST', /\/shipping_fulfillment(\/create_additional)?$/, c => {
      const id = `F-${parcels.length + 1}`
      parcels.push({ fulfillmentId: id, shipmentTrackingNumber: c.body.trackingNumber, shippingCarrierCode: c.body.shippingCarrierCode, lineItems: c.body.lineItems })
      return { status: 201, body: null, headers: { location: `https://api.ebay.com/sell/fulfillment/v1/order/${order.orderId}/shipping_fulfillment/${id}` } }
    })
  return parcels
}

describe('eBay shipping with the store\'s own courier', () => {
  it('sends carrier and tracking number when the order leaves, and further parcels as additional ones', async () => {
    const fake = withTokens(fakeEbay())
    withOrder(fake)
    const a = adapter()
    const first = await a.shipOrder!({ externalOrderId: '12-34567-89012', lineIds: ['10001'], logistics: 'self', tracking: { courier: 'FedEx', trackingNumber: '7712 3456 7890', shipDate: '2026-12-22T10:00:00.000Z' } })
    expect(first).toMatchObject({ ok: true, status: 'shipped', shipment: { packetId: 'F-1', lineIds: ['10001'] } })
    const sent = fake.callsTo('POST', '/sell/fulfillment/v1/order/12-34567-89012/shipping_fulfillment')[0]
    expect(sent.body).toEqual({ lineItems: [{ lineItemId: '10001', quantity: 2 }], shippedDate: '2026-12-22T10:00:00.000Z', shippingCarrierCode: 'FedEx', trackingNumber: '771234567890' })

    const second = await a.shipOrder!({ externalOrderId: '12-34567-89012', lineIds: ['10001'], logistics: 'self', tracking: { courier: 'India Post', trackingNumber: 'EE123456789IN' } })
    expect(second.ok).toBe(true)
    expect(fake.callsTo('POST', '/sell/fulfillment/v1/order/12-34567-89012/shipping_fulfillment/create_additional')[0].body.shippingCarrierCode).toBe('IndiaPost')

    // The same tracking number again changes nothing.
    await a.shipOrder!({ externalOrderId: '12-34567-89012', lineIds: ['10001'], logistics: 'self', tracking: { courier: 'FedEx', trackingNumber: '771234567890' } })
    expect(fake.callsTo('POST', /shipping_fulfillment/)).toHaveLength(2)
  })

  it('never ships an unpaid or refunded order', async () => {
    const fake = withTokens(fakeEbay())
    withOrder(fake, usOrder({ orderPaymentStatus: 'FULLY_REFUNDED' }))
    const r = await adapter().shipOrder!({ externalOrderId: '12-34567-89012', logistics: 'self', tracking: { courier: 'FedEx', trackingNumber: '1' } })
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/must not be shipped/)
    expect(fake.callsTo('POST', /shipping_fulfillment/)).toHaveLength(0)
  })

  it('says in words what is wrong with a courier or tracking number', () => {
    expect(() => ebayCarrierCode('Blue Dart Local')).toThrow(/eBay does not know the courier "Blue Dart Local"/)
    expect(ebayCarrierCode('DHL')).toBe('DHL')
    expect(() => ebayTrackingNumber(' - ')).toThrow(/tracking number is empty/)
  })

  it('a refused tracking number comes back as a sentence, not a crash', async () => {
    const fake = withTokens(fakeEbay())
    withOrder(fake)
    fake.on('POST', '/sell/fulfillment/v1/order/12-34567-89012/shipping_fulfillment', () => ({ status: 400, body: { errors: [{ errorId: 32100, message: 'Invalid tracking number.', longMessage: 'The tracking number is not valid for the carrier.' }] } }))
    const r = await adapter().shipOrder!({ externalOrderId: '12-34567-89012', logistics: 'self', tracking: { courier: 'FedEx', trackingNumber: 'ABC' } })
    expect(r).toEqual({ ok: false, message: 'eBay says: The tracking number is not valid for the carrier.' })
  })
})
