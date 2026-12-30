import { describe, it, expect, vi, beforeAll } from 'vitest'
import { randomUUID } from 'node:crypto'

// The whole road of a purchase order shipment on a scratch database of made-up rows: the supplier sends part of the
// order, the store is told, the shipment runs late, the carrier's feed says delivered, staff receive it and the stock
// goes up. Runs only against a database named jeffi_scratch_* (lightrun DB=…); skipped everywhere else.
const db = (() => { try { return new URL(process.env.DATABASE_URL ?? '').pathname.slice(1) } catch { return '' } })()
const ON = !!process.env.API_DB && /^jeffi_scratch_\w+$/.test(db)

const mails = vi.hoisted(() => ({ store: [] as Array<{ to: string; subject: string }> }))
vi.mock('../../src/lib/mail', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  sendStoreMail: vi.fn(async (to: string, _locale: unknown, subject: string) => { mails.store.push({ to, subject }); return { ok: true } }),
  sendPOReceiveNotificationEmail: vi.fn(async () => ({ ok: true })),
}))

const store = vi.hoisted(() => new Map<string, Buffer>())
vi.mock('../../src/storage', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  putObject: vi.fn(async (key: string, body: Buffer) => { store.set(key, body) }),
  getPdf: vi.fn(async (key: string) => store.get(key)!),
}))

import { runAsPlatform, query, queryOne, queryMany } from '@jeffi/tenancy'
import { NextRequest } from '../../src/next'
import { readShipmentInput, saveShipment, loadShipments, cancelShipment } from '../../src/lib/po-shipments'
import * as system from '../../src/admin/po/shipments-system'
import * as receive from '../../src/admin/po/receive'
import * as staff from '../../src/admin/po/shipments'
import { postShipment } from '../../src/tenant/po-shipment-public'

const PO = randomUUID()
const L1 = randomUUID()
const L2 = randomUUID()
let admin = ''
let product = ''
let supplierName = ''
const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
const req = (path: string, body?: unknown, claims: Record<string, unknown> = { internal: true }) => {
  const r = new NextRequest(`http://docs.local${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
  r.claims = claims as never
  return r
}
const ctx = (p: Record<string, string>) => ({ params: Promise.resolve(p) })
const asStore = <T>(fn: () => Promise<T>) => runAsPlatform(fn, admin)
const stock = async () => Number((await queryOne<{ q: string }>(`SELECT inventory_quantity AS q FROM products WHERE id = $1`, [product]))!.q ?? 0)
const notices = () => queryMany<{ type: string }>(`SELECT type FROM admin_notifications WHERE type LIKE 'po_shipment_%' AND link LIKE $1 ORDER BY created_at`, [`%${PO}%`])

describe.skipIf(!ON)('purchase order shipment, end to end (scratch database)', () => {
  let sid = ''

  beforeAll(async () => {
    await runAsPlatform(async () => {
      admin = (await queryOne<{ id: string }>(`SELECT id FROM admins ORDER BY created_at LIMIT 1`))!.id
      const s = (await queryOne<{ id: string; name: string }>(`SELECT id, name FROM suppliers ORDER BY created_at LIMIT 1`))!
      supplierName = s.name
      product = (await queryOne<{ id: string }>(
        `SELECT id FROM products WHERE perishable IS NOT TRUE AND serialized IS NOT TRUE AND has_variants IS NOT TRUE ORDER BY created_at LIMIT 1`
      ))!.id
      await query(`INSERT INTO purchase_orders (id, po_number, supplier_id, status, order_date, currency, view_token) VALUES ($1, $2, $3, 'sent', CURRENT_DATE, 'INR', $4)`,
        [PO, `PO-FLOW-${PO.slice(0, 6)}`, s.id, randomUUID()])
      for (const [id, qty] of [[L1, 10], [L2, 4]] as const) {
        await query(`INSERT INTO purchase_order_items (id, po_id, product_id, product_name, quantity, unit_cost, total_cost, quantity_received, purchase_unit_factor, gst_inclusive)
                     VALUES ($1, $2, $3, 'Made-up item', $4, 50, $5, 0, 1, false)`, [id, PO, product, qty, qty * 50])
      }
    })
  })

  it('the supplier sends part of the order from the order page, with the invoice, and the store is told', async () => {
    await asStore(async () => {
      const fd = new FormData()
      for (const [k, v] of Object.entries({ mode: 'courier', carrier_name: 'Made-up Couriers', tracking_number: 'MU123', tracking_url: 'https://track.example/{number}', dispatched_on: day(-3), expected_on: day(-1), [`qty_${L1}`]: '6', [`qty_${L2}`]: '' })) fd.set(k, v)
      fd.set('doc_invoice', new Blob([Buffer.from('%PDF-1.4\n%made-up\n')], { type: 'application/pdf' }), 'invoice.pdf')
      const wire = new Request('http://docs.local/x', { method: 'POST', body: fd })
      const fake = { headers: { 'content-type': wire.headers.get('content-type') }, body: new Uint8Array(await wire.arrayBuffer()) }
      const sent: { code?: number; location?: string } = {}
      const reply: any = { code: (c: number) => { sent.code = c; return reply }, header: (k: string, v: string) => { if (k === 'location') sent.location = v; return reply }, type: () => reply, send: () => reply }
      const pageData = { po: { id: PO, po_number: `PO-FLOW-${PO.slice(0, 6)}`, supplier_name: supplierName, view_token: 'tok' }, items: [{ id: L1 }, { id: L2 }] }
      await postShipment(fake as any, reply, pageData as any, null)
      expect(sent).toMatchObject({ code: 303, location: '/tok?saved=added#shipments' })
      await vi.waitFor(async () => expect((await notices()).length).toBe(1))
      const [s] = await loadShipments(PO)
      sid = s.id
      expect(s.documents.map(d => [d.kind, d.file_name])).toEqual([['invoice', 'invoice.pdf']])
      const paper = await staff.paper(req('/x', undefined, { internal: true, adminId: admin, role: 'super_admin', scopes: ['inventory:read'] }), ctx({ id: PO, sid, did: s.documents[0].id }))
      expect(paper.headers.get('content-type')).toBe('application/pdf')
      expect(Buffer.from(await paper.arrayBuffer()).toString().startsWith('%PDF')).toBe(true)
      expect(s).toMatchObject({ seq: 1, status: 'created', created_by: 'supplier' })
      expect(s.items.map(i => [i.po_item_id, Number(i.quantity)])).toEqual([[L1, 6]])
      expect((await notices()).map(n => n.type)).toEqual(['po_shipment_sent'])
      expect(mails.store.length).toBe(1)
      expect(mails.store[0].subject).toContain(supplierName)
    })
  })

  it('more than is left cannot be sent, and a correction is kept in the timeline', async () => {
    await asStore(async () => {
      const over = readShipmentInput({ mode: 'courier', carrier_name: 'Made-up Couriers', lines: [{ po_item_id: L1, quantity: '5' }] })
      const r = await saveShipment(PO, (over as any).input, { by: 'supplier' })
      expect(r).toMatchObject({ ok: false, errors: { lines: 'tooMany' } })
      const fix = readShipmentInput({ mode: 'courier', carrier_name: 'Made-up Couriers', tracking_number: 'MU124', tracking_url: 'https://track.example/{number}', dispatched_on: day(-3), expected_on: day(-1), lines: [{ po_item_id: L1, quantity: '6' }] })
      const c = await saveShipment(PO, (fix as any).input, { by: 'supplier' }, sid)
      expect(c).toMatchObject({ ok: true, changed: ['tracking_number'] })
      const [s] = await loadShipments(PO)
      expect(s.events.map(e => e.kind)).toEqual(expect.arrayContaining(['created', 'edited']))
    })
  })

  it('the job marks it late once and tells the store once', async () => {
    await asStore(async () => {
      const first = await system.late(req('/system/po-shipments/late'))
      expect((await first.json()).late).toBeGreaterThanOrEqual(1)
      const again = await (await system.late(req('/system/po-shipments/late'))).json()
      expect(again.late).toBe(0)
      expect((await notices()).filter(n => n.type === 'po_shipment_late').length).toBe(1)
      expect((await system.late(req('/system/po-shipments/late', {}, { internal: true, adminId: admin }))).status).toBe(403)
    })
  })

  it('the carrier feed says delivered once, however often it repeats', async () => {
    await asStore(async () => {
      const body = { status: 'delivered', happened_at: new Date().toISOString(), location: 'Store gate', external_id: 'ship24:flow-1' }
      expect(await (await system.feed(req(`/system/po-shipments/${sid}/events`, body), ctx({ sid }))).json()).toMatchObject({ written: true, status: 'delivered' })
      expect(await (await system.feed(req(`/system/po-shipments/${sid}/events`, body), ctx({ sid }))).json()).toMatchObject({ written: false })
      expect((await notices()).filter(n => n.type === 'po_shipment_delivered').length).toBe(1)
    })
  })

  it('staff receive the goods against the shipment: stock goes up, the order is part received, the shipment is closed', async () => {
    await asStore(async () => {
      const before = await stock()
      const claims = { internal: true, adminId: admin, role: 'super_admin', scopes: ['inventory:read', 'inventory:write'] }
      const items = [{ po_item_id: L1, product_id: product, variant_id: null, sub_variant_id: null, quantity_received: 6, unit_cost: 50, purchase_unit_factor: 1 }]
      const res = await receive.POST(req(`/admin/inventory/po/${PO}/receive`, { items, notes: 'flow', shipment_id: sid }, claims), ctx({ id: PO }))
      expect(res.status, JSON.stringify(await res.clone().json())).toBe(200)
      expect(await stock()).toBe(before + 6)
      const po = await queryOne<{ status: string }>(`SELECT status FROM purchase_orders WHERE id = $1`, [PO])
      expect(po!.status).toBe('partial')
      const [s] = await loadShipments(PO)
      expect(s.received_at).toBeTruthy()
      const grn = await queryOne<{ shipment_id: string }>(`SELECT shipment_id FROM grns WHERE po_id = $1`, [PO])
      expect(grn!.shipment_id).toBe(sid)
      const twice = await receive.POST(req(`/admin/inventory/po/${PO}/receive`, { items, shipment_id: sid }, claims), ctx({ id: PO }))
      expect(twice.status).toBe(409)
    })
  })

  it('a received shipment can no longer be corrected; the rest can still be sent', async () => {
    await asStore(async () => {
      const fix = readShipmentInput({ mode: 'courier', carrier_name: 'Other', lines: [{ po_item_id: L1, quantity: '6' }] })
      expect(await saveShipment(PO, (fix as any).input, { by: 'supplier' }, sid)).toMatchObject({ ok: false, errors: { form: 'alreadyReceived' } })
      const rest = readShipmentInput({ mode: 'own_vehicle', vehicle_number: 'MH12AB1234', lines: [{ po_item_id: L1, quantity: '4' }, { po_item_id: L2, quantity: '4' }] })
      expect(await saveShipment(PO, (rest as any).input, { by: 'supplier' })).toMatchObject({ ok: true })
    })
  })
})

describe.skipIf(!ON)('purchase order shipment: short receipts and two people receiving at once (scratch database)', () => {
  const PO2 = randomUUID()
  const L = randomUUID()
  const claims = () => ({ internal: true, adminId: admin, role: 'super_admin', scopes: ['inventory:read', 'inventory:write'] })
  const ship = (qty: number) => readShipmentInput({ mode: 'courier', carrier_name: 'Made-up Couriers', lines: [{ po_item_id: L, quantity: String(qty) }] })
  const take = (qty: number, shipmentId?: string) => receive.POST(
    req(`/admin/inventory/po/${PO2}/receive`, { items: [{ po_item_id: L, product_id: product, variant_id: null, sub_variant_id: null, quantity_received: qty, unit_cost: 50, purchase_unit_factor: 1 }], ...(shipmentId ? { shipment_id: shipmentId } : {}) }, claims()),
    ctx({ id: PO2 })
  )
  const left = async () => (await (await staff.GET(req(`/admin/inventory/po/${PO2}/shipments`, undefined, claims()), ctx({ id: PO2 }))).json()).lines[0].left

  beforeAll(async () => {
    await runAsPlatform(async () => {
      const s = (await queryOne<{ id: string }>(`SELECT id FROM suppliers ORDER BY created_at LIMIT 1`))!
      await query(`INSERT INTO purchase_orders (id, po_number, supplier_id, status, order_date, currency, view_token) VALUES ($1, $2, $3, 'sent', CURRENT_DATE, 'INR', $4)`,
        [PO2, `PO-FLOW-${PO2.slice(0, 6)}`, s.id, randomUUID()])
      await query(`INSERT INTO purchase_order_items (id, po_id, product_id, product_name, quantity, unit_cost, total_cost, quantity_received, purchase_unit_factor, gst_inclusive)
                   VALUES ($1, $2, $3, 'Made-up item', 10, 50, 500, 0, 1, false)`, [L, PO2, product])
    })
  })

  it('10 shipped and 6 received: the missing 4 can be sent again, not more', async () => {
    await asStore(async () => {
      const first = await saveShipment(PO2, (ship(10) as any).input, { by: 'supplier' })
      expect(first.ok).toBe(true)
      expect(await left()).toBe(0)
      expect((await take(6, (first as any).id)).status).toBe(200)
      expect(await left()).toBe(4)
      expect(await saveShipment(PO2, (ship(5) as any).input, { by: 'supplier' })).toMatchObject({ ok: false, errors: { lines: 'tooMany' } })
      expect(await saveShipment(PO2, (ship(4) as any).input, { by: 'supplier' })).toMatchObject({ ok: true })
    })
  })

  it('a receipt without a shipment counts as well', async () => {
    await asStore(async () => {
      const [open] = (await loadShipments(PO2)).filter(s => !s.received_at && !s.cancelled_at)
      await cancelShipment(PO2, open.id, { by: 'supplier' })
      expect(await left()).toBe(4)
      expect((await take(1)).status).toBe(200)
      expect(await left()).toBe(3)
    })
  })

  it('two receipts of one shipment at the same moment: one goes through, the other is refused, stock moves once', async () => {
    await asStore(async () => {
      const s = await saveShipment(PO2, (ship(3) as any).input, { by: 'supplier' })
      const before = await stock()
      const both = await Promise.all([take(3, (s as any).id), take(3, (s as any).id)])
      expect(both.map(r => r.status).sort()).toEqual([200, 409])
      expect(await stock()).toBe(before + 3)
      expect(Number((await queryOne<{ q: string }>(`SELECT quantity_received AS q FROM purchase_order_items WHERE id = $1`, [L]))!.q)).toBe(10)
      expect((await queryMany(`SELECT id FROM grns WHERE shipment_id = $1`, [(s as any).id])).length).toBe(1)
    })
  })
})
