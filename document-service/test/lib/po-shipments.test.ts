import { describe, it, expect, vi, beforeEach } from 'vitest'

const client = { query: vi.fn() }
vi.mock('@jeffi/tenancy', () => ({
  withTransaction: vi.fn(async (fn: (c: unknown) => unknown) => fn(client)),
  queryOne: vi.fn(),
  queryMany: vi.fn(async () => []),
  currentTenant: () => ({ tenantId: 'ten1' }),
}))
vi.mock('../../src/storage', () => ({ putObject: vi.fn(async () => {}), getPdf: vi.fn(async () => Buffer.from('%PDF')) }))

import { addDocument, addStatus, cancelShipment, readDocument, readShipmentInput, saveShipment } from '../../src/lib/po-shipments'
import { queryOne } from '@jeffi/tenancy'
import { putObject } from '../../src/storage'

const PO = '11111111-1111-4111-8111-111111111111'
const SID = '22222222-2222-4222-8222-222222222222'
const L1 = '44444444-4444-4444-8444-444444444444'
const PDF = new TextEncoder().encode('%PDF-1.4 paper')

/** A client that answers by the statement's start; other writes return nothing. */
function answer(rows: Record<string, unknown[]>) {
  client.query.mockImplementation(async (sql: string) => {
    for (const [k, v] of Object.entries(rows)) if (sql.includes(k)) return { rows: v, rowCount: v.length }
    return { rows: [], rowCount: 1 }
  })
}
const sql = () => client.query.mock.calls.map(c => String(c[0]))
const input = (qty: number) => {
  const r = readShipmentInput({ mode: 'courier', carrier_name: 'Fast', tracking_number: 'AB1', lines: [{ po_item_id: L1, quantity: qty }] })
  if (!r.ok) throw new Error('bad input')
  return r.input
}

beforeEach(() => vi.clearAllMocks())

describe('saveShipment', () => {
  it('adds the next shipment of the order with its lines and a created event', async () => {
    answer({ 'FROM purchase_orders': [{ id: PO, status: 'sent' }], 'FROM purchase_order_items': [{ id: L1, quantity: '10' }], 'MAX(seq)': [{ n: 2 }], 'INSERT INTO po_shipments': [{ id: SID }] })
    const r = await saveShipment(PO, input(4), { by: 'supplier' })
    expect(r).toEqual({ ok: true, id: SID, created: true, changed: [] })
    const insert = client.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO po_shipments'))!
    expect(insert[1].slice(0, 2)).toEqual([PO, 2])
    expect(client.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO po_shipment_items'))![1]).toEqual([SID, L1, 4])
    expect(sql().some(s => s.includes('INSERT INTO po_shipment_events'))).toBe(true)
  })

  it('never sends more than is left after the other open shipments', async () => {
    answer({ 'FROM purchase_orders': [{ id: PO, status: 'partial' }], 'FROM purchase_order_items': [{ id: L1, quantity: '10' }], 'JOIN po_shipments': [{ po_item_id: L1, quantity: '7' }] })
    expect(await saveShipment(PO, input(4), { by: 'supplier' })).toEqual({ ok: false, status: 400, errors: { lines: 'tooMany' } })
    expect(sql().some(s => s.includes('INSERT INTO po_shipments'))).toBe(false)
  })

  it('refuses a closed order and a received shipment', async () => {
    answer({ 'FROM purchase_orders': [{ id: PO, status: 'received' }] })
    expect(await saveShipment(PO, input(1), { by: 'supplier' })).toMatchObject({ ok: false, status: 409, errors: { form: 'orderClosed' } })
    answer({ 'FROM purchase_orders': [{ id: PO, status: 'sent' }], 'FROM po_shipments s WHERE s.id': [{ id: SID, received_at: '2026-12-20', items: [] }] })
    expect(await saveShipment(PO, input(1), { by: 'supplier' }, SID)).toMatchObject({ ok: false, status: 409, errors: { form: 'alreadyReceived' } })
  })

  it('a correction says which fields and lines changed, and staff are named', async () => {
    const before = { id: SID, mode: 'courier', carrier_name: 'Fast', tracking_number: 'OLD', received_at: null, cancelled_at: null, items: [{ po_item_id: L1, quantity: '4' }] }
    answer({ 'FROM purchase_orders': [{ id: PO, status: 'sent' }], 'FROM po_shipments s WHERE s.id': [before], 'FROM purchase_order_items': [{ id: L1, quantity: '10' }] })
    const r = await saveShipment(PO, input(5), { by: 'staff', adminId: 'a1' }, SID)
    expect(r).toEqual({ ok: true, id: SID, created: false, changed: ['tracking_number', 'lines'] })
    const ev = client.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO po_shipment_events'))!
    expect(ev[1]).toEqual([SID, 'edited', null, null, 'tracking_number, lines', null, 'staff', null, 'a1', false])
  })
})

describe('cancelShipment and addStatus', () => {
  it('calls off once and never a received one', async () => {
    answer({ 'SELECT received_at, cancelled_at': [{ received_at: null, cancelled_at: null }] })
    expect(await cancelShipment(PO, SID, { by: 'supplier' })).toEqual({ ok: true })
    answer({ 'SELECT received_at, cancelled_at': [{ received_at: '2026-12-20', cancelled_at: null }] })
    expect(await cancelShipment(PO, SID, { by: 'supplier' })).toMatchObject({ ok: false, errors: { form: 'alreadyReceived' } })
  })

  it('keeps the latest status by time, and refuses an unknown status or a future time', async () => {
    answer({ 'SELECT status, cancelled_at': [{ status: 'created', cancelled_at: null }], "kind = 'status'": [{ status: 'in_transit', happened_at: '2026-12-21', needs_attention: false }], 'INSERT INTO po_shipment_events': [{}] })
    expect(await addStatus(PO, SID, { status: 'in_transit', externalId: 'x1' }, { by: 'system' })).toEqual({ ok: true, written: true, status: 'in_transit', before: 'created' })
    expect(await addStatus(PO, SID, { status: 'teleported' }, { by: 'system' })).toMatchObject({ ok: false, errors: { status: 'pickStatus' } })
    expect(await addStatus(PO, SID, { status: 'delivered', happenedAt: '2999-01-01T00:00:00Z' }, { by: 'system' })).toMatchObject({ ok: false, errors: { happened_at: 'badDate' } })
  })
})

describe('papers', () => {
  it('stores a PDF privately under the store, order and shipment', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ received_at: null, cancelled_at: null, docs: 0 }).mockResolvedValueOnce({ id: 'd1' })
    expect(await addDocument(PO, SID, { name: 'in\u0000v.pdf', bytes: PDF, kind: 'invoice' }, 'supplier')).toEqual({ ok: true, id: 'd1' })
    expect(vi.mocked(putObject).mock.calls[0][0]).toMatch(new RegExp(`^po-shipments/ten1/${PO}/${SID}/[0-9a-f-]+\\.pdf$`))
  })

  it('refuses an empty file, another type, a full shipment and a received one for the supplier', async () => {
    expect(await addDocument(PO, SID, { name: 'a', bytes: new Uint8Array(), kind: 'lr' }, 'supplier')).toMatchObject({ errors: { documents: 'emptyFile' } })
    expect(await addDocument(PO, SID, { name: 'a', bytes: new TextEncoder().encode('<svg/>'), kind: 'lr' }, 'supplier')).toMatchObject({ errors: { documents: 'fileType' } })
    vi.mocked(queryOne).mockResolvedValueOnce({ received_at: null, cancelled_at: null, docs: 10 })
    expect(await addDocument(PO, SID, { name: 'a.pdf', bytes: PDF, kind: 'lr' }, 'supplier')).toMatchObject({ errors: { documents: 'tooManyFiles' } })
    vi.mocked(queryOne).mockResolvedValueOnce({ received_at: '2026-12-20', cancelled_at: null, docs: 0 })
    expect(await addDocument(PO, SID, { name: 'a.pdf', bytes: PDF, kind: 'lr' }, 'supplier')).toMatchObject({ errors: { form: 'alreadyReceived' } })
    expect(putObject).not.toHaveBeenCalled()
  })

  it('reads a paper only through its order and shipment', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null)
    expect(await readDocument(PO, SID, 'd1')).toBeNull()
    expect(vi.mocked(queryOne).mock.calls[0][1]).toEqual(['d1', SID, PO])
  })
})
