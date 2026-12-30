import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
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
  let storeEmail: string | null | undefined

  beforeAll(async () => {
    await runAsPlatform(async () => {
      admin = (await queryOne<{ id: string }>(`SELECT id FROM admins ORDER BY created_at LIMIT 1`))!.id
      // The store's own address gets the mail; a fresh database has none, so the test gives it one and puts it back after.
      storeEmail = (await queryOne<{ value: string | null }>(`SELECT value FROM site_settings WHERE key = 'business_email'`))?.value
      await query(`INSERT INTO site_settings (key, value) VALUES ('business_email', 'store@example.test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`)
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

  afterAll(async () => {
    await runAsPlatform(() => storeEmail === undefined
      ? query(`DELETE FROM site_settings WHERE key = 'business_email'`)
      : query(`UPDATE site_settings SET value = $1 WHERE key = 'business_email'`, [storeEmail]))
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
      expect(mails.store).toHaveLength(1)
      expect(mails.store[0]).toMatchObject({ to: 'store@example.test' })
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

describe.skipIf(!ON)('purchase order shipment: tracking, notices and counts (scratch database)', () => {
  const SUP = randomUUID()
  const sys = (path: string, body?: unknown) => req(path, body)
  const newPo = async (status = 'sent', qty = 100) => {
    const po = randomUUID()
    const line = randomUUID()
    await query(`INSERT INTO purchase_orders (id, po_number, supplier_id, status, order_date, currency, view_token) VALUES ($1, $2, $3, $4, CURRENT_DATE, 'INR', $5)`,
      [po, `PO-FLOW-${po.slice(0, 6)}`, SUP, status, randomUUID()])
    await query(`INSERT INTO purchase_order_items (id, po_id, product_id, product_name, quantity, unit_cost, total_cost, quantity_received, purchase_unit_factor, gst_inclusive)
                 VALUES ($1, $2, $3, 'Made-up item', $4, 50, $5, 0, 1, false)`, [line, po, product, qty, qty * 50])
    return { po, line }
  }
  const send = async (o: { po: string; line: string }, more: Record<string, unknown> = {}) => {
    const r = await saveShipment(o.po, (readShipmentInput({ mode: 'courier', carrier_name: 'Made-up Couriers', tracking_number: 'AA111', lines: [{ po_item_id: o.line, quantity: '1' }], ...more }) as any).input, { by: 'supplier' })
    expect(r.ok).toBe(true)
    return (r as any).id as string
  }
  const row = (sid: string) => queryOne<Record<string, any>>(`SELECT tracker_state, tracker_id, late_notified_at, status, needs_attention FROM po_shipments WHERE id = $1`, [sid])
  const feed = async (sid: string, body: Record<string, unknown>) => {
    const res = await system.feed(sys(`/system/po-shipments/${sid}/events`, { happened_at: new Date().toISOString(), ...body }), ctx({ sid }))
    return { status: res.status, body: await res.json() }
  }
  const noticesOf = (po: string) => queryMany<{ type: string }>(`SELECT type FROM admin_notifications WHERE link LIKE $1`, [`%${po}%`])

  beforeAll(async () => {
    await runAsPlatform(() => query(`INSERT INTO suppliers (id, name) VALUES ($1, 'Made-up Supplier Flow')`, [SUP]))
  })

  it('a called-off shipment takes the carrier’s events without an error', async () => {
    await asStore(async () => {
      const o = await newPo()
      const sid = await send(o)
      await cancelShipment(o.po, sid, { by: 'supplier' })
      expect(await feed(sid, { status: 'in_transit', external_id: 'ship24:c1', tracking_number: 'AA111' })).toEqual({ status: 200, body: { written: false, status: null } })
    })
  })

  it('a corrected number gets a new tracker and drops the old number’s events; a new day can be late again', async () => {
    await asStore(async () => {
      const o = await newPo()
      const sid = await send(o, { expected_on: day(-2) })
      await query(`UPDATE po_shipments SET tracker_state = 'registered', tracker_id = 'trk-old' WHERE id = $1`, [sid])
      await system.late(sys('/system/po-shipments/late'))
      expect((await row(sid))!.late_notified_at).toBeTruthy()
      const fix = readShipmentInput({ mode: 'courier', carrier_name: 'Made-up Couriers', tracking_number: 'BB222', expected_on: day(-1), lines: [{ po_item_id: o.line, quantity: '1' }] })
      expect((await saveShipment(o.po, (fix as any).input, { by: 'supplier' }, sid)).ok).toBe(true)
      expect(await row(sid)).toMatchObject({ tracker_state: null, tracker_id: null, late_notified_at: null })
      expect((await feed(sid, { status: 'in_transit', external_id: 'ship24:o1', tracking_number: 'AA111' })).body.written).toBe(false)
      expect((await feed(sid, { status: 'in_transit', external_id: 'ship24:n1', tracking_number: 'bb 222' })).body.written).toBe(true)
      expect((await (await system.late(sys('/system/po-shipments/late'))).json()).late).toBeGreaterThanOrEqual(1)
    })
  })

  it('trouble that keeps the status still tells the store', async () => {
    await asStore(async () => {
      const o = await newPo()
      const sid = await send(o)
      await feed(sid, { status: 'in_transit', external_id: 'ship24:t1' })
      expect((await noticesOf(o.po)).filter(n => n.type === 'po_shipment_attention')).toHaveLength(0)
      await feed(sid, { status: 'in_transit', external_id: 'ship24:t2', needs_attention: true, note: 'Held at customs' })
      expect((await noticesOf(o.po)).filter(n => n.type === 'po_shipment_attention')).toHaveLength(1)
    })
  })

  it('an order takes at most 30 shipments, called-off ones included', async () => {
    await asStore(async () => {
      const o = await newPo()
      await query(`INSERT INTO po_shipments (po_id, seq, carrier_name, cancelled_at) SELECT $1, g, 'Made-up', NOW() FROM generate_series(1, 30) g`, [o.po])
      expect(await saveShipment(o.po, (readShipmentInput({ mode: 'courier', carrier_name: 'C', lines: [{ po_item_id: o.line, quantity: '1' }] }) as any).input, { by: 'supplier' }))
        .toMatchObject({ ok: false, errors: { form: 'tooManyShipments' } })
    })
  })

  it('a cancelled order neither runs late nor counts as on the way', async () => {
    await asStore(async () => {
      const o = await newPo()
      const sid = await send(o, { expected_on: day(-3) })
      await query(`UPDATE purchase_orders SET status = 'cancelled' WHERE id = $1`, [o.po])
      await system.late(sys('/system/po-shipments/late'))
      expect((await row(sid))!.late_notified_at).toBeNull()
      const claims = { internal: true, adminId: admin, role: 'super_admin', scopes: ['inventory:read'] }
      const open = await (await staff.open(Object.assign(new NextRequest(`http://docs.local/admin/inventory/po/shipments?supplier_id=${SUP}`), { claims }))).json()
      expect(open.shipments.some((s: any) => s.id === sid)).toBe(false)
    })
  })

  it('the counts per supplier cover every shipment, not only the 200 listed', async () => {
    await asStore(async () => {
      const claims = { internal: true, adminId: admin, role: 'super_admin', scopes: ['inventory:read'] }
      const get = async () => (await staff.open(Object.assign(new NextRequest(`http://docs.local/admin/inventory/po/shipments?supplier_id=${SUP}`), { claims }))).json()
      const was = (await get()).suppliers[0] ?? { on_the_way: 0, late: 0 }
      const o = await newPo()
      await query(`INSERT INTO po_shipments (po_id, seq, carrier_name, expected_on) SELECT $1, g, 'Made-up', CURRENT_DATE - 5 FROM generate_series(1, 205) g`, [o.po])
      const open = await get()
      expect(open.shipments).toHaveLength(200)
      expect(open.suppliers[0]).toMatchObject({ supplier_id: SUP, on_the_way: was.on_the_way + 205, late: was.late + 205 })
    })
  })
})
