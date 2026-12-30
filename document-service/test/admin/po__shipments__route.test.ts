import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INDIA_REGION } from '@jeffi/i18n'
import { NextRequest } from '../../src/next.js'

vi.mock('@jeffi/tenancy', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn(), getClient: vi.fn() }))
vi.mock('../../src/lib/store-region.js', () => ({ getStoreRegion: vi.fn(async () => INDIA_REGION) }))
vi.mock('../../src/lib/po-shipment-notify.js', () => ({ notifyStore: vi.fn(async () => {}) }))
vi.mock('../../src/lib/po-shipments.js', async orig => ({
  ...(await orig<any>()),
  loadShipments: vi.fn(async () => []),
  saveShipment: vi.fn(),
  cancelShipment: vi.fn(),
  addStatus: vi.fn(),
  addDocument: vi.fn(),
  readDocument: vi.fn(),
}))

import * as ship from '../../src/admin/po/shipments.js'
import * as system from '../../src/admin/po/shipments-system.js'
import { query, queryMany, queryOne } from '@jeffi/tenancy'
import { addDocument, addStatus, cancelShipment, loadShipments, readDocument, saveShipment } from '../../src/lib/po-shipments.js'
import { notifyStore } from '../../src/lib/po-shipment-notify.js'

const PO = '11111111-1111-4111-8111-111111111111'
const SID = '22222222-2222-4222-8222-222222222222'
const DID = '33333333-3333-4333-8333-333333333333'
const L1 = '44444444-4444-4444-8444-444444444444'
const writer = { internal: true, adminId: 'a1', tenantId: 't1', role: 'administrator', scopes: [] }
const reader = { internal: true, adminId: 'a2', tenantId: 't1', role: 'staff', scopes: ['inventory:read'] }
const job = { internal: true, tenantId: 't1' }

function req(method: string, url: string, body?: unknown, claims: any = writer) {
  const r = new NextRequest(`http://documents${url}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
  r.claims = claims
  return r
}
const ctx = (p: Record<string, string>) => ({ params: Promise.resolve(p) })
const input = { mode: 'courier', carrier_name: 'Fast Courier', tracking_number: 'AB1', lines: [{ po_item_id: L1, quantity: 2 }] }

beforeEach(() => vi.clearAllMocks())

describe('staff routes for a purchase order shipments', () => {
  it('GET /admin/inventory/po/:id/shipments lists them with what is left per line', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: PO, status: 'sent' })
    vi.mocked(queryMany).mockResolvedValueOnce([{ id: L1, quantity: '10' }])
    vi.mocked(loadShipments).mockResolvedValueOnce([{ id: SID, cancelled_at: null, items: [{ po_item_id: L1, quantity: '4' }] }] as any)
    const res = await ship.GET(req('GET', `/admin/inventory/po/${PO}/shipments`, undefined, reader), ctx({ id: PO }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.lines).toEqual([{ po_item_id: L1, ordered: 10, left: 6 }])
    expect(body.shipments).toHaveLength(1)
  })

  it('needs a write scope to change anything, and a valid id', async () => {
    expect((await ship.POST(req('POST', `/admin/inventory/po/${PO}/shipments`, input, reader), ctx({ id: PO }))).status).toBe(403)
    expect((await ship.POST(req('POST', '/admin/inventory/po/nope/shipments', input), ctx({ id: 'nope' }))).status).toBe(404)
    expect((await ship.GET(req('GET', `/admin/inventory/po/${PO}/shipments`, undefined, null), ctx({ id: PO }))).status).toBe(401)
    expect(saveShipment).not.toHaveBeenCalled()
  })

  it('POST /admin/inventory/po/:id/shipments saves as staff; a bad form returns its errors by field', async () => {
    vi.mocked(saveShipment).mockResolvedValueOnce({ ok: true, id: SID, created: true, changed: [] })
    const ok = await ship.POST(req('POST', `/admin/inventory/po/${PO}/shipments`, input), ctx({ id: PO }))
    expect(ok.status).toBe(201)
    expect(saveShipment).toHaveBeenCalledWith(PO, expect.objectContaining({ carrier_name: 'Fast Courier' }), { by: 'staff', adminId: 'a1' })
    const badForm = await ship.POST(req('POST', `/admin/inventory/po/${PO}/shipments`, { ...input, carrier_name: '' }), ctx({ id: PO }))
    expect(badForm.status).toBe(400)
    expect((await badForm.json()).errors).toEqual({ carrier_name: 'carrierNeeded' })
  })

  it('PATCH /admin/inventory/po/:id/shipments/:sid corrects it; a received one is refused', async () => {
    vi.mocked(saveShipment).mockResolvedValueOnce({ ok: true, id: SID, created: false, changed: ['tracking_number'] })
    const ok = await ship.PATCH(req('PATCH', `/admin/inventory/po/${PO}/shipments/${SID}`, input), ctx({ id: PO, sid: SID }))
    expect(await ok.json()).toEqual({ id: SID, changed: ['tracking_number'] })
    vi.mocked(saveShipment).mockResolvedValueOnce({ ok: false, status: 409, errors: { form: 'alreadyReceived' } })
    expect((await ship.PATCH(req('PATCH', `/admin/inventory/po/${PO}/shipments/${SID}`, input), ctx({ id: PO, sid: SID }))).status).toBe(409)
  })

  it('POST /admin/inventory/po/:id/shipments/:sid/cancel and /status', async () => {
    vi.mocked(cancelShipment).mockResolvedValueOnce({ ok: true })
    expect((await ship.cancel(req('POST', `/admin/inventory/po/${PO}/shipments/${SID}/cancel`), ctx({ id: PO, sid: SID }))).status).toBe(200)
    vi.mocked(addStatus).mockResolvedValueOnce({ ok: true, written: true, status: 'in_transit', before: 'created' })
    const res = await ship.status(req('POST', `/admin/inventory/po/${PO}/shipments/${SID}/status`, { status: 'in_transit', location: 'Hub' }), ctx({ id: PO, sid: SID }))
    expect(await res.json()).toEqual({ status: 'in_transit' })
    expect(addStatus).toHaveBeenCalledWith(PO, SID, expect.objectContaining({ status: 'in_transit', location: 'Hub' }), { by: 'staff', adminId: 'a1' })
  })

  it('POST /admin/inventory/po/:id/shipments/:sid/documents takes base64 and GET serves it privately', async () => {
    vi.mocked(addDocument).mockResolvedValueOnce({ ok: true, id: DID })
    const data = Buffer.from('%PDF-1.4 x').toString('base64')
    const up = await ship.upload(req('POST', `/admin/inventory/po/${PO}/shipments/${SID}/documents`, { kind: 'lr', name: 'lr.pdf', data }), ctx({ id: PO, sid: SID }))
    expect(up.status).toBe(201)
    expect(addDocument).toHaveBeenCalledWith(PO, SID, expect.objectContaining({ kind: 'lr', name: 'lr.pdf' }), 'staff')
    expect((await ship.upload(req('POST', `/admin/inventory/po/${PO}/shipments/${SID}/documents`, { kind: 'lr' }), ctx({ id: PO, sid: SID }))).status).toBe(400)
    vi.mocked(readDocument).mockResolvedValueOnce({ body: Buffer.from('%PDF'), type: 'application/pdf', name: 'lr.pdf' })
    const got = await ship.paper(req('GET', `/admin/inventory/po/${PO}/shipments/${SID}/documents/${DID}`, undefined, reader), ctx({ id: PO, sid: SID, did: DID }))
    expect(got.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('GET /admin/inventory/po/shipments counts what is on the way and late per supplier', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([
      { id: 's1', supplier_id: 'sup1', supplier_name: 'A', late: true },
      { id: 's2', supplier_id: 'sup1', supplier_name: 'A', late: false },
    ])
      .mockResolvedValueOnce([{ supplier_id: 'sup1', supplier_name: 'A', on_the_way: 2, late: 1 }])
    const res = await ship.open(req('GET', '/admin/inventory/po/shipments', undefined, reader))
    expect((await res.json()).suppliers).toEqual([{ supplier_id: 'sup1', supplier_name: 'A', on_the_way: 2, late: 1 }])
    expect((await ship.open(req('GET', '/admin/inventory/po/shipments?supplier_id=x', undefined, reader))).status).toBe(400)
  })
})

describe('system routes for shipments', () => {
  const ref = { id: SID, seq: 1, po_id: PO, po_number: 'PO/1', supplier_name: 'A', expected_on: '2026-12-20' }

  it('refuse a token that carries an admin', async () => {
    expect((await system.late(req('POST', '/system/po-shipments/late', {}, writer))).status).toBe(403)
  })

  it('POST /system/po-shipments/late marks each late shipment once and tells the store', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([ref])
    const res = await system.late(req('POST', '/system/po-shipments/late', {}, job))
    expect(await res.json()).toEqual({ late: 1 })
    expect(query).toHaveBeenCalledWith(expect.stringContaining("'late'"), [SID])
    expect(notifyStore).toHaveBeenCalledWith('late', expect.objectContaining({ shipmentId: SID, poNumber: 'PO/1' }))
  })

  it('GET /system/po-shipments/trackable and POST /system/po-shipments/:sid/tracker', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([{ id: SID }])
    expect((await (await system.trackable(req('GET', '/system/po-shipments/trackable', undefined, job))).json()).shipments).toHaveLength(1)
    expect((await system.tracker(req('POST', `/system/po-shipments/${SID}/tracker`, { state: 'odd' }, job), ctx({ sid: SID }))).status).toBe(400)
    expect((await system.tracker(req('POST', `/system/po-shipments/${SID}/tracker`, { state: 'registered', id: 'trk1' }, job), ctx({ sid: SID }))).status).toBe(200)
    expect(query).toHaveBeenCalledWith(expect.stringContaining('tracker_state'), [SID, 'registered', 'trk1', null])
  })

  it('POST /system/po-shipments/:sid/events tells the store of a delivery, once', async () => {
    vi.mocked(queryOne).mockResolvedValue(ref)
    vi.mocked(addStatus).mockResolvedValueOnce({ ok: true, written: true, status: 'delivered', before: 'in_transit' })
    await system.feed(req('POST', `/system/po-shipments/${SID}/events`, { status: 'delivered', external_id: 'e1' }, job), ctx({ sid: SID }))
    expect(addStatus).toHaveBeenCalledWith(PO, SID, expect.objectContaining({ externalId: 'e1' }), { by: 'system' })
    expect(notifyStore).toHaveBeenCalledWith('delivered', expect.anything())
    vi.mocked(addStatus).mockResolvedValueOnce({ ok: true, written: false, status: 'delivered', before: 'delivered' })
    await system.feed(req('POST', `/system/po-shipments/${SID}/events`, { status: 'delivered', external_id: 'e1' }, job), ctx({ sid: SID }))
    expect(notifyStore).toHaveBeenCalledTimes(1)
  })
})
