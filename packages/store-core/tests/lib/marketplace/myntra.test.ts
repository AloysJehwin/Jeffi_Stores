import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const db = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ ...db, withTransaction: vi.fn() }))

import { clearMyntraSessions, myntraAdapter } from '@/lib/marketplace/myntra'
import { matchMyntraRoute, parseMyntraPush, normalizeMyntraEvent } from '@/lib/marketplace/myntra-push'
import { AdapterUnavailableError } from '@/lib/marketplace/adapter'
import { clearTokenCache } from '@/lib/marketplace/http'

const fields = { merchant_id: 'M-1', secret_key: 'sk', warehouse_ids: '11, 12' }
const onSession = vi.fn(async () => {})
const live = (model = 'ppmp') => myntraAdapter({ mode: 'live', fields: { ...fields, fulfilment_model: model } }, { onSession })

const envelope = (call: Record<string, string>, body: unknown) => parseMyntraPush({ myntra: { ...call, body } })[0]
const order = {
  sellerOrderId: 'SO-1',
  orderDate: '2026-11-07 15:25:00',
  warehouse: '11',
  receiverName: 'A Buyer',
  mobile: '9999999999',
  city: 'Chennai',
  stateName: 'Tamil Nadu',
  zipcode: '600001',
  orderLineEntries: [
    { orderLineId: 'L1', sku: 'TEE-RED-M', quantity: 1, unitSalePriceWithoutTax: 475, taxEntries: [{ unitTaxAmount: 24 }] },
    { orderLineId: 'L2', sku: 'TEE-BLU-L', quantity: 1, lineFinalAmount: 549 },
  ],
}

function stubApi() {
  const calls: { url: string; init: RequestInit }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      const auth = url.includes('/authorization/')
      const body = url.includes('readyToDispatch') ? { statusType: 'SUCCESS', data: { packetId: 'P-1', trackingNumber: 'TRK-1', courierCode: 'ML' } } : { statusType: 'SUCCESS' }
      return new Response(JSON.stringify(body), { status: 200, headers: auth ? { access_token: 'at', refresh_token: 'rt' } : {} })
    })
  )
  return calls
}

const held = (over: Record<string, unknown> = {}) => ({
  externalOrderId: 'SO-1',
  status: 'accepted' as const,
  total: 1048,
  raw: { warehouse: '11' },
  lines: [
    { lineId: 'L1', sku: 'TEE-RED-M', quantity: 1, unitPrice: 499, unitTax: 24, status: 'accepted' as const },
    { lineId: 'L2', sku: 'TEE-BLU-L', quantity: 1, unitPrice: 549, unitTax: null, status: 'accepted' as const },
  ],
  packetLines: [] as string[],
  returnKnown: false,
  ...over,
})
const known = (call: Record<string, string>, body: unknown, context = held()) => {
  const ev = envelope(call, body)
  return normalizeMyntraEvent({ ...ev, payload: { ...(ev.payload as object), context } }, 'ppmp')!
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  vi.unstubAllGlobals()
  clearTokenCache()
  clearMyntraSessions()
})

describe('myntra callbacks', () => {
  it('matches the paths Myntra calls and nothing else', () => {
    expect(matchMyntraRoute('POST', ['storefront', 'v4', 'order', 'SO-1'])).toEqual({ kind: 'order.create', sellerOrderId: 'SO-1' })
    expect(matchMyntraRoute('PUT', ['storefront', 'v4', 'packet', 'P-1', 'shipped'])).toEqual({ kind: 'packet.event', packetId: 'P-1', event: 'shipped' })
    expect(matchMyntraRoute('GET', ['storefront', 'v4', 'order', 'SO-1'])).toBeNull()
  })

  it('reads a new order, dropping the buyer; PPMP is accepted, Omni waits for the seller', () => {
    const ev = envelope({ kind: 'order.create', sellerOrderId: 'SO-1' }, order)
    expect(JSON.stringify(ev.payload)).not.toMatch(/A Buyer|9999999999/)
    const o = normalizeMyntraEvent(ev, 'ppmp')!
    expect(o).toMatchObject({ externalOrderId: 'SO-1', status: 'accepted', total: 1048, placedAt: '2026-11-07T09:55:00.000Z', shipping: { city: 'Chennai', postalCode: '600001' } })
    expect(o.lines[0]).toMatchObject({ lineId: 'L1', sku: 'TEE-RED-M', unitPrice: 499, unitTax: 24 })
    expect(normalizeMyntraEvent(ev, 'omni')!.status).toBe('created')
  })

  it('cancels only the named line, and the order once every line is named', () => {
    const one = known({ kind: 'order.event', sellerOrderId: 'SO-1', event: 'itemCancellation' }, { orderLineEntries: [{ orderLineId: 'L1' }] })
    expect(one.status).toBe('accepted')
    expect(one.lines).toEqual([expect.objectContaining({ lineId: 'L1', status: 'cancelled' })])
    const all = known({ kind: 'order.event', sellerOrderId: 'SO-1', event: 'itemCancellation' }, { orderLineEntries: [{ orderLineId: 'L1' }, { orderLineId: 'L2' }] })
    expect(all.status).toBe('cancelled')
  })

  it('follows the packet to shipped and delivered', () => {
    const o = known({ kind: 'packet.event', packetId: 'P-1', event: 'delivered' }, { eventTime: '2026-11-09 10:00:00' }, held({ packetLines: ['L1', 'L2'] }))
    expect(o).toMatchObject({ status: 'delivered', shipment: { packetId: 'P-1', deliveredAt: '2026-11-09T04:30:00.000Z' } })
  })

  it('reads a courier return as an RTO of the matched SKU, and parks items it cannot match', () => {
    const call = { kind: 'return.create', returnId: 'cou_P-1' }
    const o = known(call, { sellerOrderId: 'SO-1', status: 'CREATED', items: [{ sku: 'TEE-RED-M', quantity: 1 }] })
    expect(o.returnInfo).toMatchObject({ externalReturnId: 'cou_P-1', type: 'rto', status: 'initiated', lineIds: ['L1'] })
    expect(o.status).toBe('accepted')
    expect(() => known(call, { sellerOrderId: 'SO-1', status: 'CREATED', items: [{ sku: 'NOPE', quantity: 1 }] })).toThrow(AdapterUnavailableError)
  })

  it('parks what it does not recognise', () => {
    expect(() => parseMyntraPush({ something: 'else' })).toThrow(AdapterUnavailableError)
    expect(() => known({ kind: 'order.event', sellerOrderId: 'SO-1', event: 'brandNew' }, {})).toThrow(AdapterUnavailableError)
  })
})

describe('myntra API calls', () => {
  it('generates a token once, keeps the pair, and sends it without a scheme', async () => {
    const calls = stubApi()
    const adapter = live()
    const r = await adapter.pushInventory([{ sku: 'TEE-RED-M', quantity: 4 }])
    await adapter.pushInventory([{ sku: 'TEE-RED-M', quantity: 3 }])
    expect(r).toEqual([{ sku: 'TEE-RED-M', warehouseId: undefined, ok: true, error: undefined }])
    expect(calls.map(c => c.url.replace('https://api.pretr.com', ''))).toEqual(['/authorization/generate_token', '/partner/v4/inventory/update', '/partner/v4/inventory/update'])
    expect(calls[1].init.headers as Record<string, string>).toMatchObject({ access_token: 'at', 'x-partner-store': 'MYNTRA' })
    expect(JSON.parse(String(calls[1].init.body))).toEqual([{ quantity: 4, sku: 'TEE-RED-M', processingSla: 1, store_code: '11' }])
    expect(onSession).toHaveBeenCalledWith(expect.objectContaining({ refresh_token: 'rt' }))
  })

  it('packs through ready to dispatch, then marks ready to ship by tracking number', async () => {
    const calls = stubApi()
    const adapter = live()
    const packed = await adapter.orderAction({ action: 'pack', externalOrderId: 'SO-1', lineIds: ['L1'] })
    expect(packed).toMatchObject({ ok: true, status: 'packed', shipment: { packetId: 'P-1', trackingNumber: 'TRK-1', courier: 'ML' } })
    const ready = await adapter.orderAction({ action: 'ready_to_dispatch', externalOrderId: 'SO-1', lineIds: ['L1'], trackingNumber: 'TRK-1' })
    expect(ready.status).toBe('ready_to_dispatch')
    expect(calls.map(c => c.url).slice(1)).toEqual([
      'https://api.pretr.com/partner/v4/order/readyToDispatch/',
      'https://api.pretr.com/partner/v4/trackingNumber/TRK-1/readyToShip',
    ])
    await expect(adapter.orderAction({ action: 'ready_to_dispatch', externalOrderId: 'SO-1', lineIds: ['L1'] })).rejects.toThrow('no Myntra tracking number')
  })

  it('rejects an Omni order with a reason id, and has no accept step for PPMP', async () => {
    const calls = stubApi()
    await live('omni').orderAction({ action: 'reject', externalOrderId: 'SO-1', lineIds: ['L1'], reason: 'MQD', status: 'created' })
    expect(calls[1].url).toBe('https://api.pretr.com/partner/v4/order/SO-1/REJECT')
    expect(JSON.parse(String(calls[1].init.body)).orderLineEntries).toEqual([{ orderLineId: 'L1', rejectionReasonId: 5 }])
    await expect(live().orderAction({ action: 'accept', externalOrderId: 'SO-1', lineIds: ['L1'] })).rejects.toThrow('no acceptance')
  })

  it('says there is no sandbox address rather than calling one', async () => {
    const calls = stubApi()
    const r = await myntraAdapter({ mode: 'sandbox', fields }, { onSession }).test()
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/no sandbox/)
    expect(calls).toHaveLength(0)
  })
})
