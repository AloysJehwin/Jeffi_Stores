import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearTokenCache } from '@/lib/marketplace/http'
import { jiomartAdapter, jiomartKonnect, jiomartPushPrices, jiomartReturnChecked } from '@/lib/marketplace/jiomart/adapter'
import { jiomartListings, LISTING_SENTENCE } from '@/lib/marketplace/jiomart/listings'
import { konnectEvents } from '@/lib/marketplace/konnect/orders'
import { fakeKonnect } from './fake-konnect'

const fields = { connect_via: 'konnect', konnect_username: 'store-user', konnect_password: 'store-pass', warehouse_ids: 'LOC-1, LOC-2' }
const creds = (extra: Record<string, unknown> = {}) => ({ mode: 'sandbox' as const, fields, push_token: 'our-secret', ...extra })

let api: ReturnType<typeof fakeKonnect>
beforeEach(() => {
  clearTokenCache()
  api = fakeKonnect()
})
afterEach(() => vi.unstubAllGlobals())

describe('JioMart through Fynd Konnect: sign-in', () => {
  it('signs in on the test host and checks with one listing row', async () => {
    const r = await jiomartAdapter(creds()).test()
    expect(r).toEqual({ ok: true, message: 'Fynd Konnect accepted the sign-in (test account).' })
    expect(api.calls[0].path).toBe('/aggregator/v1/token')
    expect(api.path('/ims/v3/listings')[0].query.get('page_size')).toBe('1')
    expect(api.path('/ims/v3/listings')[0].token).toBe('tok-1')
  })

  it('says in words when the password is wrong, without the password', async () => {
    const r = await jiomartAdapter(creds({ fields: { ...fields, konnect_password: 'wrong-pass' } })).test()
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/refused the sign-in/)
    expect(r.message).not.toContain('wrong-pass')
  })

  it('refuses a Konnect address that is not a public https host, as the repository checks it', async () => {
    for (const host of ['https://10.0.0.5:6443', 'https://localhost', 'http://konnect.example.com', 'https://konnect.example.com/api']) {
      expect(() => jiomartAdapter(creds({ fields: { ...fields, konnect_host: host } })), host).toThrow(/public https address/)
    }
    expect(() => jiomartAdapter(creds({ fields: { ...fields, konnect_host: 'https://konnect.example.com' } }))).not.toThrow()
    expect(api.calls).toHaveLength(0)
  })

  it('names what is missing before calling anybody', async () => {
    const r = await jiomartAdapter(creds({ fields: { connect_via: 'konnect' } })).test()
    expect(r.message).toBe('Enter the Konnect user name. Enter the Konnect password. Enter at least one selling location ID from Konnect.')
    expect(api.calls).toHaveLength(0)
  })

  it('asks for the live address Fynd gives, in every answer and without calling anybody', async () => {
    const ask = 'Ask Fynd for your Konnect address and type it here.'
    // Saved before the address was a must: the channel still stands.
    const a = jiomartAdapter(creds({ mode: 'live', session: { konnect_token: 'tok-1', konnect_token_expires_at: String(Date.now() + 86_400_000) } }))
    expect(await a.test()).toEqual({ ok: false, message: ask })
    await expect(a.pollOrders!(new Date())).rejects.toThrow(ask)
    expect(await a.pushInventory([{ sku: 'DRILL-500', quantity: 4 }])).toEqual([{ sku: 'DRILL-500', warehouseId: 'LOC-1', ok: false, error: ask }])
    expect(await a.orderAction({ action: 'pack', externalOrderId: 'J-1' })).toEqual({ ok: false, message: ask })
    await expect(a.document!('label', 'J-1')).rejects.toThrow(ask)
    expect(api.calls).toHaveLength(0)
    const typed = jiomartAdapter(creds({ mode: 'live', fields: { ...fields, konnect_host: 'https://konnect.example.com' } }))
    expect(await typed.test()).toEqual({ ok: true, message: 'Fynd Konnect accepted the sign-in (live account).' })
  })

  it('promises the next run in a run only: nothing comes back to a pressed button', async () => {
    vi.stubGlobal('setTimeout', (fn: () => void) => void queueMicrotask(fn))
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('fetch failed'))))
    const a = jiomartAdapter(creds())
    const later = 'Fynd Konnect could not be reached. Try again in a few minutes.'
    expect(await a.test()).toEqual({ ok: false, message: later })
    expect(await a.orderAction({ action: 'ready_to_dispatch', externalOrderId: 'J-1' })).toEqual({ ok: false, message: later })
    const next = 'Fynd Konnect could not be reached. It is tried again on the next run.'
    await expect(a.pollOrders!(new Date())).rejects.toThrow(next)
    expect((await a.pushInventory([{ sku: 'DRILL-500', quantity: 4 }]))[0].error).toBe(next)
    await expect(a.hydrate!({ key: 'k', type: 'order', externalOrderId: 'J-1', occurredAt: null, payload: {} })).rejects.toThrow(next)
  })

  it('renews an ended token once and goes on', async () => {
    const a = jiomartAdapter(creds())
    await a.pushInventory([{ sku: 'DRILL-500', quantity: 4 }])
    api.expireTokens()
    const res = await a.pushInventory([{ sku: 'DRILL-500', quantity: 3 }])
    expect(res).toEqual([{ sku: 'DRILL-500', warehouseId: 'LOC-1', ok: true }])
    expect(api.path('/aggregator/v1/token')).toHaveLength(2)
    expect(api.path('/ims/v3/inventory').map(c => c.token)).toEqual(['tok-1', 'tok-1', 'tok-2'])
  })

  it('keeps the token for 24 hours and reuses a kept one', async () => {
    const a = jiomartAdapter(creds())
    await a.test()
    const s = a.session!()!
    expect(s.konnect_token).toBe('tok-1')
    expect(Number(s.konnect_token_expires_at) - Date.now()).toBeGreaterThan(86_000_000)
    clearTokenCache()
    const b = jiomartAdapter(creds({ session: s }))
    await b.pushInventory([{ sku: 'DRILL-500', quantity: 1 }])
    expect(api.path('/aggregator/v1/token')).toHaveLength(1)
  })
})

describe('JioMart through Fynd Konnect: stock and price', () => {
  it('sends 1,200 stock rows in three calls of at most 500, to the first location unless told', async () => {
    const updates = Array.from({ length: 1200 }, (_, i) => ({ sku: `SKU-${i}`, quantity: i % 7 }))
    const res = await jiomartAdapter(creds()).pushInventory(updates)
    expect(api.path('/ims/v3/inventory').map(c => c.body.length)).toEqual([500, 500, 200])
    expect(res.every(r => r.ok && r.warehouseId === 'LOC-1')).toBe(true)
    expect(api.path('/ims/v3/inventory')[0].body[3]).toEqual({ location_id: 'LOC-1', sku: 'SKU-3', quantity: 3 })
  })

  it('names a refused row and keeps the rest', async () => {
    const res = await jiomartAdapter(creds()).pushInventory([
      { sku: 'GOOD', quantity: 2 },
      { sku: 'BAD-1', quantity: 1, warehouseId: 'LOC-2' },
    ])
    expect(res).toEqual([
      { sku: 'GOOD', warehouseId: 'LOC-1', ok: true },
      { sku: 'BAD-1', warehouseId: 'LOC-2', ok: false, error: 'SKU not mapped' },
    ])
  })

  it('sends prices to the paisa and refuses a price above the MRP itself', async () => {
    const client = jiomartKonnect(creds())
    const res = await jiomartPushPrices(client, [{ sku: 'A', price: 499.999, mrp: 599 }, { sku: 'B', price: 700, mrp: 650 }], { locations: ['LOC-1'], currency: 'INR' })
    expect(api.path('/ims/v3/price')[0].body).toEqual([{ location_id: 'LOC-1', sku: 'A', esp: 500, mrp: 599, currency: 'INR' }])
    expect(res.find(r => r.sku === 'B')).toMatchObject({ ok: false, error: 'The selling price is above the MRP; JioMart refuses that.' })
  })

  it('shows per product whether it is matched, with what to do', async () => {
    api.listings.push({ sku: 'DRILL-500', channel: 'JIOMART', is_active: true }, { sku: 'SAW-1', channel: 'JIOMART', is_active: false }, { sku: 'TAP-1', channel: 'AJIO_VMS', is_active: true })
    const rows = await jiomartListings(jiomartKonnect(creds()), ['DRILL-500', 'SAW-1', 'TAP-1'])
    expect(rows.map(r => [r.sku, r.state])).toEqual([
      ['DRILL-500', 'active'],
      ['SAW-1', 'inactive'],
      ['TAP-1', 'unmatched'],
    ])
    expect(rows[2].sentence).toBe(LISTING_SENTENCE.unmatched)
  })
})

describe('JioMart through Fynd Konnect: an order', () => {
  it('a self-shipped order JioMart did not invoice leaves under our invoice number', async () => {
    api.add({ id: 'S1', is_self_ship: true, orderStatus: 'CONFIRMED' })
    const invoiceFor = vi.fn(async () => ({ number: 'JS/26-27/0077' }))
    const a = jiomartAdapter(creds(), { invoiceFor })
    const r = await a.shipOrder!({ externalOrderId: 'S1', logistics: 'self', tracking: { trackingNumber: 'DLV-1', courier: 'Delhivery' } } as any)
    expect(r.ok).toBe(true)
    expect(invoiceFor).toHaveBeenCalledWith('S1')
    expect(api.path('/oms/v3/shipment/invoiceUpdate')[0].body[0]).toMatchObject({ orderId: 'S1', invoiceNumber: 'JS/26-27/0077', invoiceType: 'sale' })
  })

  it('comes in by polling, is accepted, invoiced with our number, packed, labelled and dispatched', async () => {
    api.add({ id: 'K1' })
    api.add({ id: 'A1', orderingChannel: 'AJIO_VMS' })
    const invoiceFor = vi.fn(async () => ({ number: 'JS/26-27/0042' }))
    const a = jiomartAdapter(creds(), { invoiceFor })
    const events = await a.pollOrders!(new Date('2026-12-19T00:00:00Z'))
    expect(api.path('/oms/v3/shipment').every(c => c.query.get('orderingChannel') === 'JIOMART')).toBe(true)
    expect(events.map(e => e.externalOrderId)).toEqual(['K1'])

    const order = a.normalize(events[0])!
    expect(order).toMatchObject({ externalOrderId: 'K1', status: 'created', total: 999.99, logistics: 'marketplace', shipping: { city: 'Chennai', state: 'Tamil Nadu', postalCode: '600001' } })
    expect(order.lines[0]).toMatchObject({ lineId: 'K1-1', sku: 'DRILL-500', quantity: 3, unitPrice: 333.33, mrp: 400 })

    expect(await a.orderAction({ action: 'accept', externalOrderId: 'K1' })).toEqual({ ok: true, status: 'accepted' })
    expect(api.path('/oms/v3/shipment/confirm')[0].body).toEqual([{ orderId: 'K1', orderItems: [{ orderItemId: 'K1-1', quantity: 3 }] }])

    const packed = await a.orderAction({ action: 'pack', externalOrderId: 'K1', packet: { weightGrams: 1800, lengthCm: 30, breadthCm: 20, heightCm: 10 } })
    expect(packed).toMatchObject({ ok: true, status: 'packed', shipment: { packetId: 'K1', trackingNumber: 'AWB123', courier: 'Shadowfax' } })
    expect(api.path('/oms/v3/shipment/invoiceUpdate')[0].body[0]).toMatchObject({
      orderId: 'K1',
      invoiceNumber: 'JS/26-27/0042',
      invoiceType: 'sale',
      packages: [{ packageId: 'K1', packageLengthCm: 30, packageWidthCm: 20, packageHeightCm: 10, packageWeightGms: 1800 }],
    })
    const steps = api.calls.filter(c => c.path.startsWith('/oms/v3/shipment/') && c.method === 'POST').map(c => c.path.split('/').pop())
    expect(steps).toEqual(['confirm', 'invoiceUpdate', 'courierDetails', 'pack'])

    const label = await a.document('label', 'K1')
    expect(label.body.toString()).toBe('%PDF-label')
    expect((await a.document('invoice', 'K1')).body.toString()).toBe('%PDF-invoice')

    expect(await a.orderAction({ action: 'ready_to_dispatch', externalOrderId: 'K1' })).toEqual({ ok: true, status: 'ready_to_dispatch' })
    const later = await a.hydrate!({ key: 'k', type: 'bag_picked', externalOrderId: 'K1', occurredAt: null, payload: { id: 'K1', event: 'bag_picked' } })
    const shipped = a.normalize(later)!
    expect(shipped).toMatchObject({ status: 'shipped', invoiceRef: 'JS/26-27/0042', shipment: { trackingNumber: 'AWB123', courier: 'Shadowfax' } })
  })

  it('does not number a second invoice when JioMart already issued one', async () => {
    api.add({ id: 'K2', orderStatus: 'CONFIRMED', invoiceNumber: 'JIO-INV-9', invoiceType: 'sale' })
    const invoiceFor = vi.fn(async () => ({ number: 'JS/26-27/0043' }))
    const r = await jiomartAdapter(creds(), { invoiceFor }).orderAction({ action: 'pack', externalOrderId: 'K2' })
    expect(r.ok).toBe(true)
    expect(invoiceFor).not.toHaveBeenCalled()
    expect(api.path('/oms/v3/shipment/invoiceUpdate')).toHaveLength(0)
  })

  it('refuses to pack without an invoice number, in words', async () => {
    api.add({ id: 'K3', orderStatus: 'CONFIRMED' })
    const r = await jiomartAdapter(creds()).orderAction({ action: 'pack', externalOrderId: 'K3' })
    expect(r).toEqual({ ok: false, message: 'Number the invoice of this order first; JioMart needs our invoice number before packing.' })
  })

  it('ships with our own courier and marks it delivered', async () => {
    api.add({ id: 'K4', orderStatus: 'CONFIRMED', is_self_ship: true })
    const a = jiomartAdapter(creds())
    const r = await a.shipOrder!({ externalOrderId: 'K4', logistics: 'self', tracking: { courier: 'Delhivery', trackingNumber: 'DLV-1' } })
    expect(r).toMatchObject({ ok: true, status: 'shipped', shipment: { trackingNumber: 'DLV-1', courier: 'Delhivery' } })
    expect(api.path('/oms/v3/shipment/awb')[0].body).toEqual([{ orderId: 'K4', awbNumber: 'DLV-1', courierName: 'Delhivery', autoDispatch: true }])
    expect(await a.markDelivered!({ externalOrderId: 'K4' })).toEqual({ ok: true, status: 'delivered' })
  })

  it('is cancelled by the customer: the notice makes us read the order again', async () => {
    api.add({ id: 'K5', orderStatus: 'CANCELLED' })
    const a = jiomartAdapter(creds())
    const [ev] = a.parsePush({ id: 'K5', event: 'cancelled_customer', orderStatus: 'CREATED', orderItems: [] }, new Headers())
    const read = await a.hydrate!(ev)
    expect(a.normalize(read)).toMatchObject({ externalOrderId: 'K5', status: 'cancelled', lines: [{ sku: 'DRILL-500' }] })
  })

  it('cancels only before the invoice, and says why after', async () => {
    api.add({ id: 'K6' })
    api.add({ id: 'K7', orderStatus: 'PROCESSING' })
    const a = jiomartAdapter(creds())
    expect(await a.orderAction({ action: 'cancel', externalOrderId: 'K6', reason: 'out_of_stock' })).toEqual({ ok: true, status: 'cancelled' })
    expect(api.path('/oms/v3/shipment/cancel')[0].body[0]).toMatchObject({ orderId: 'K6', reasonCode: '1' })
    const late = await a.orderAction({ action: 'cancel', externalOrderId: 'K7' })
    expect(late.ok).toBe(false)
    expect(late.message).toMatch(/only before the invoice/)
  })

  it('keeps a state nobody knows, saying so, and reads a refused parcel as coming back', async () => {
    const a = jiomartAdapter(creds())
    api.add({ id: 'K9', orderStatus: 'LOST_IN_SPACE' })
    const [odd] = konnectEvents({ data: [api.orders.get('K9')] }, 'poll')
    expect(() => a.normalize(odd)).toThrow(/state \("LOST_IN_SPACE"\) this store doesn't know yet; it is kept and read again later/)
    api.add({ id: 'K10', orderStatus: 'RTO' })
    const [rto] = konnectEvents({ data: [api.orders.get('K10')] }, 'poll')
    expect(a.normalize(rto)).toMatchObject({ status: 'returned', returnInfo: { type: 'rto', status: 'in_transit' } })
  })

  it('is returned with one piece bad', async () => {
    api.add({ id: 'K8', orderStatus: 'RETURN_DELIVERED' })
    const a = jiomartAdapter(creds())
    const [ev] = konnectEvents({ data: [api.orders.get('K8')] }, 'poll')
    expect(a.normalize(ev)).toMatchObject({ status: 'returned', returnInfo: { externalReturnId: 'K8-R-K8-1', type: 'customer', status: 'received' } })
    const r = await jiomartReturnChecked(jiomartKonnect(creds()), 'K8', [{ orderItemId: 'K8-1', good: 2, bad: 1, remarks: 'Cracked casing' }])
    expect(r).toEqual({ ok: true })
    expect(api.path('/oms/v3/shipment/return')[0].body).toEqual([
      {
        orderId: 'K8',
        orderItems: [
          { orderItemId: 'K8-1', quantity: 2, badQc: false },
          { orderItemId: 'K8-1', quantity: 1, badQc: true, reasonCode: '122', remarks: 'Cracked casing' },
        ],
      },
    ])
  })
})

describe('JioMart notices', () => {
  const notice = { id: 'K9', event: 'new', orderStatus: 'CREATED', updatedAt: '2026-12-20T10:00:00Z' }

  it('records the same notice twice as one event', () => {
    const a = jiomartAdapter(creds())
    const [one] = a.parsePush(notice, new Headers())
    const [two] = a.parsePush(structuredClone(notice), new Headers())
    expect(one.key).toBe(two.key)
  })

  it('takes a notice only with our secret in the address or header', () => {
    const a = jiomartAdapter(creds())
    const base = 'https://shop.example.in/api/webhooks/marketplaces/jiomart'
    expect(a.verifyPush!({ headers: new Headers(), url: `${base}?key=our-secret`, method: 'POST' })).toBe(true)
    expect(a.verifyPush!({ headers: new Headers({ 'x-push-token': 'our-secret' }), url: base, method: 'POST' })).toBe(true)
    expect(a.verifyPush!({ headers: new Headers(), url: `${base}?key=wrong`, method: 'POST' })).toBe(false)
    expect(a.verifyPush!({ headers: new Headers(), url: base, method: 'POST' })).toBe(false)
  })

  it('files only: calls nobody and says where to act', async () => {
    const a = jiomartAdapter({ mode: 'live', fields: { connect_via: 'files' } })
    expect(a.fileOnly).toBe(true)
    expect((await a.test()).ok).toBe(true)
    await expect(a.orderAction({ action: 'accept', externalOrderId: 'X' })).rejects.toThrow(/seller portal/)
    expect(api.calls).toHaveLength(0)
  })
})
