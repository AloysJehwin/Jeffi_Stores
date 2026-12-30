import { describe, it, expect, vi, afterEach } from 'vitest'
import { AJIO_NO_API, ajioAdapter } from '@/lib/marketplace/ajio'

const adapter = ajioAdapter({ mode: 'live', fields: { pob_id: 'DV0001' } })
const ev = (payload: unknown) => ({ key: 'k', type: 't', externalOrderId: null, occurredAt: null, payload })

afterEach(() => vi.unstubAllGlobals())

describe('ajio push mapping', () => {
  it('normalises an order push', () => {
    const body = {
      orders: [
        {
          orderId: 'FN-555',
          orderStatus: 'CONFIRMED',
          eventTime: '2026-11-07T08:00:00Z',
          shipBy: '2026-11-09T08:00:00Z',
          deliveryAddress: { city: 'Mumbai', state: 'Maharashtra', pincode: '400001' },
          items: [{ itemId: 'I1', sellerSku: 'KURTA-S', styleCode: 'ST1', quantity: 1, sellingPrice: 1299, mrp: 1999 }],
        },
      ],
    }
    const [e] = adapter.parsePush(body, new Headers())
    expect(e).toMatchObject({ externalOrderId: 'FN-555', type: 'order.confirmed' })
    expect(adapter.normalize(e)).toMatchObject({
      channel: 'ajio',
      externalOrderId: 'FN-555',
      status: 'accepted',
      dispatchBy: '2026-11-09T08:00:00.000Z',
      shipping: { city: 'Mumbai', postalCode: '400001' },
      lines: [{ lineId: 'I1', sku: 'KURTA-S', styleId: 'ST1', quantity: 1, unitPrice: 1299, mrp: 1999 }],
    })
  })

  it('reads the B2B purchase order event (raised when packed)', () => {
    const rec = { orderId: 'FN-555', eventType: 'PO_CREATED', poNumber: 'PO-42', poDate: '2026-11-07', poAmount: '980.50', buyerGstin: '27AABCR1718E1ZL', buyerName: 'Reliance Retail Ltd' }
    const [e] = adapter.parsePush(rec, new Headers())
    expect(e.type).toBe('PO_CREATED')
    const o = adapter.normalize(e)!
    expect(o.status).toBe('packed')
    expect(o.po).toEqual({ number: 'PO-42', date: '2026-11-07T00:00:00.000Z', amount: 980.5, buyerGstin: '27AABCR1718E1ZL', buyerName: 'Reliance Retail Ltd' })
  })

  it('maps events to statuses', () => {
    const status = (orderStatus: string) => adapter.normalize(ev({ orderId: 'FN-1', orderStatus }))!.status
    expect(['NEW', 'CONFIRMED', 'PACKED', 'Ready To Dispatch', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'RTO'].map(status)).toEqual([
      'created',
      'accepted',
      'packed',
      'ready_to_dispatch',
      'shipped',
      'delivered',
      'cancelled',
      'returned',
    ])
    expect(adapter.normalize(ev({ orderId: 'FN-1', orderStatus: 'SHIPPED', shipmentId: 'SH-1', awbNumber: 'AWB9', courierName: 'Delhivery' }))!.shipment).toMatchObject({
      packetId: 'SH-1',
      trackingNumber: 'AWB9',
      courier: 'Delhivery',
    })
  })

  it('never calls AJIO: it has no seller API', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect(adapter.fileOnly).toBe(true)
    await expect(adapter.pushInventory([{ sku: 'KURTA-S', quantity: 3 }])).rejects.toThrow(AJIO_NO_API)
    await expect(adapter.orderAction({ action: 'accept', externalOrderId: 'FN-1' })).rejects.toMatchObject({ status: 409 })
    await expect(adapter.document('label', 'FN-1')).rejects.toThrow(AJIO_NO_API)
    await adapter.ack(['FN-1'])
    expect(adapter.createManifest).toBeUndefined()
    expect(adapter.returnAction).toBeUndefined()
    expect(await adapter.test()).toMatchObject({ ok: true })
    expect(await ajioAdapter({ mode: 'live', fields: {} }).test()).toEqual({ ok: false, message: 'Enter the POB ID.' })
    expect(fetch).not.toHaveBeenCalled()
  })
})
