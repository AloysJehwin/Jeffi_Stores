import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'
import { renderToStaticMarkup } from 'react-dom/server'
import { defaultsForCountry, INDIA_REGION } from '@jeffi/i18n'

vi.mock('@jeffi/tenancy', async importOriginal => ({
  ...(await importOriginal<any>()),
  runAsPlatform: (fn: () => unknown) => fn(),
  runWithTenant: (_tenant: unknown, fn: () => unknown) => fn(),
  queryOne: vi.fn(async () => null),
  queryMany: vi.fn(async () => []),
}))
vi.mock('../../src/tenant/loaders', async importOriginal => ({ ...(await importOriginal<any>()), loadPurchaseOrder: vi.fn() }))
vi.mock('../../src/lib/store-region', async importOriginal => ({ ...(await importOriginal<any>()), getStoreRegion: vi.fn() }))
vi.mock('../../src/lib/po-shipment-notify', () => ({ notifyStore: vi.fn(async () => {}) }))
vi.mock('../../src/lib/po-shipments', async importOriginal => ({
  ...(await importOriginal<any>()),
  loadShipments: vi.fn(),
  saveShipment: vi.fn(),
  cancelShipment: vi.fn(),
  addDocument: vi.fn(),
  readDocument: vi.fn(),
}))

import { publicRoutes } from '../../src/tenant/public'
import { checkFiles, formInput, sameOrigin } from '../../src/tenant/po-shipment-public'
import { loadPurchaseOrder } from '../../src/tenant/loaders'
import { getStoreRegion } from '../../src/lib/store-region'
import { notifyStore } from '../../src/lib/po-shipment-notify'
import { addDocument, cancelShipment, loadShipments, readDocument, saveShipment } from '../../src/lib/po-shipments'
import { docText } from '../../src/lib/doc-text'
import PoShipments from '../../src/tenant/views/PoShipments'
import { queryOne } from '@jeffi/tenancy'
import { PO_SHIPMENT_LIMITS } from '@jeffi/api-contracts'

const TOKEN = '00000000-0000-4000-8000-0000000000aa'
const SID = '00000000-0000-4000-8000-0000000000bb'
const DID = '00000000-0000-4000-8000-0000000000cc'
const L1 = '00000000-0000-4000-8000-0000000000d1'
const HOST = 'purchaseorder.localhost'
const PDF = new TextEncoder().encode('%PDF-1.4 a paper')

const poData = (status = 'sent') => ({
  po: { id: 'po1', po_number: 'PO/7', status, view_token: TOKEN, supplier_name: 'Supplier Co', order_date: '2026-12-01', subtotal: 100, tax_amount: 0, total_amount: 100 },
  items: [{ id: L1, product_name: 'Bolt', quantity: 10, purchase_unit_factor: 1, unit_cost: 10, total_cost: 100, tax_rate: 0 }],
  grns: [],
  settings: { business_trade_name: 'Test Store' },
})

const shipment = (over: Record<string, unknown> = {}) => ({
  id: SID, po_id: 'po1', seq: 1, mode: 'courier', carrier_name: 'Fast Courier', tracking_number: 'AB123', tracking_url: null,
  vehicle_number: null, driver_name: null, driver_phone: null, eway_bill_no: null, dispatched_on: '2026-12-20', expected_on: '2026-12-24',
  parcels: 2, weight_kg: '4.5', note: null, status: 'in_transit', status_at: null, needs_attention: false, tracker_state: null,
  created_by: 'supplier', received_at: null, grn_id: null, cancelled_at: null, created_at: '2026-12-20T10:00:00Z', updated_at: '2026-12-20T10:00:00Z',
  items: [{ po_item_id: L1, quantity: '4' }],
  documents: [{ id: DID, kind: 'invoice', file_name: 'invoice.pdf', content_type: 'application/pdf', size_bytes: 10, uploaded_by: 'supplier', created_at: '2026-12-20T10:00:00Z' }],
  events: [{ id: 'e1', kind: 'created', status: null, location: null, note: null, happened_at: '2026-12-20T10:00:00Z', source: 'supplier', needs_attention: false }],
  ...over,
})

async function app() {
  const a = Fastify()
  await a.register(publicRoutes)
  return a
}

async function multipart(fields: Record<string, string>, files: Array<{ field: string; name: string; bytes: Uint8Array }> = []) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  for (const f of files) fd.append(f.field, new Blob([f.bytes]), f.name)
  const r = new Response(fd)
  return { payload: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type')! }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION as any)
  vi.mocked(loadPurchaseOrder).mockResolvedValue(poData() as any)
  vi.mocked(loadShipments).mockResolvedValue([])
  vi.mocked(queryOne).mockImplementation((async (sql: string, args?: unknown[]) => (sql.includes('view_token') && args?.[0] === TOKEN ? { id: 'po1' } : null)) as any)
})

describe('the shipment form, read as the shared input', () => {
  it('takes one line per filled qty_<line> of this order and ignores lines of other orders', () => {
    const input = formInput({ [`qty_${L1}`]: ' 2,5 ', qty_l2: '', qty_other: '3', mode: 'courier', carrier_name: 'X' }, [L1, 'l2'])
    expect(input.lines).toEqual([{ po_item_id: L1, quantity: '2.5' }])
    expect(input.carrier_name).toBe('X')
  })

  it('accepts papers by their bytes, not their names', () => {
    expect(checkFiles([{ field: 'doc_invoice', name: 'a.pdf', bytes: PDF }])).toMatchObject({ ok: true, docs: [{ kind: 'invoice' }] })
    expect(checkFiles([{ field: 'doc_invoice', name: 'a.pdf', bytes: new TextEncoder().encode('<html>') }])).toEqual({ ok: false, key: 'fileType' })
    expect(checkFiles([{ field: 'doc_script', name: 'a.pdf', bytes: PDF }])).toEqual({ ok: false, key: 'fileType' })
    expect(checkFiles([{ field: 'doc_lr', name: 'big.pdf', bytes: new Uint8Array(10 * 1024 * 1024 + 1).fill(37) }])).toEqual({ ok: false, key: 'fileTooBig' })
    const five = Array.from({ length: 5 }, () => ({ field: 'doc_other', name: 'p.pdf', bytes: PDF }))
    expect(checkFiles(five)).toEqual({ ok: false, key: 'tooManyFiles' })
  })

  it('refuses a post that another site sends', () => {
    const req = (headers: Record<string, string>) => ({ headers }) as any
    expect(sameOrigin(req({ host: HOST }))).toBe(true)
    expect(sameOrigin(req({ host: HOST, origin: `https://${HOST}` }))).toBe(true)
    expect(sameOrigin(req({ host: HOST, origin: 'https://elsewhere.test' }))).toBe(false)
    expect(sameOrigin(req({ host: HOST, origin: 'null' }))).toBe(false)
  })
})

describe('the purchase order page with its shipments', () => {
  it('shows each shipment with its tracking, papers and timeline, and the form for what is left', async () => {
    vi.mocked(loadShipments).mockResolvedValue([shipment()] as any)
    const res = await (await app()).inject({ url: `/t/purchaseorder/${TOKEN}`, headers: { host: HOST } })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body).toContain('id="shipments"')
    expect(res.body).toContain('Fast Courier')
    expect(res.body).toContain(`/${TOKEN}/shipments/${SID}/documents/${DID}`)
    expect(res.body).toContain('Left to send: 6')
    expect(res.body).toMatch(/>4\.5</)
    expect(res.body).not.toContain('4.500')
    expect(res.body).toContain('E-way bill number')
  })

  it('a closed order shows its shipments but no form', async () => {
    vi.mocked(loadPurchaseOrder).mockResolvedValue(poData('received') as any)
    vi.mocked(loadShipments).mockResolvedValue([shipment({ received_at: '2026-12-25T10:00:00Z' })] as any)
    const { body } = await (await app()).inject({ url: `/t/purchaseorder/${TOKEN}`, headers: { host: HOST } })
    expect(body).not.toContain('id="ship-form"')
    expect(body).toContain('no more shipments can be added')
  })
})

describe('POST shipments from the supplier page', () => {
  const post = async (url: string, body: { payload: Buffer; type: string }, headers: Record<string, string> = {}) =>
    (await app()).inject({ method: 'POST', url, payload: body.payload, headers: { host: HOST, 'content-type': body.type, ...headers } })

  it('saves the shipment and its paper, tells the store and returns to the page', async () => {
    vi.mocked(saveShipment).mockResolvedValue({ ok: true, id: SID, created: true, changed: [] })
    vi.mocked(addDocument).mockResolvedValue({ ok: true, id: DID })
    vi.mocked(loadShipments).mockResolvedValue([shipment()] as any)
    const body = await multipart({ mode: 'courier', carrier_name: 'Fast Courier', tracking_number: 'AB123', [`qty_${L1}`]: '4', expected_on: '2026-12-24' }, [{ field: 'doc_invoice', name: 'inv.pdf', bytes: PDF }])
    const res = await post(`/t/purchaseorder/${TOKEN}/shipments`, body, { origin: `http://${HOST}` })
    expect(res.statusCode).toBe(303)
    expect(res.headers.location).toBe(`/${TOKEN}?saved=added#shipments`)
    expect(saveShipment).toHaveBeenCalledWith('po1', expect.objectContaining({ carrier_name: 'Fast Courier', lines: [{ po_item_id: L1, quantity: 4 }] }), { by: 'supplier' }, null)
    expect(addDocument).toHaveBeenCalledWith('po1', SID, expect.objectContaining({ kind: 'invoice', name: 'inv.pdf' }), 'supplier')
    expect(notifyStore).toHaveBeenCalledWith('sent', expect.objectContaining({ poId: 'po1', poNumber: 'PO/7', shipmentId: SID, seq: 1, expectedOn: '2026-12-24' }))
  })

  it('shows the form again with what is wrong, and saves nothing', async () => {
    const res = await post(`/t/purchaseorder/${TOKEN}/shipments`, await multipart({ mode: 'courier', [`qty_${L1}`]: '4' }))
    expect(res.statusCode).toBe(400)
    expect(res.body).toContain('Please name the courier or transporter.')
    expect(saveShipment).not.toHaveBeenCalled()
  })

  it('refuses a paper that is not a PDF or photo before saving', async () => {
    const body = await multipart({ mode: 'courier', carrier_name: 'C', [`qty_${L1}`]: '1' }, [{ field: 'doc_invoice', name: 'x.pdf', bytes: new TextEncoder().encode('MZ...') }])
    const res = await post(`/t/purchaseorder/${TOKEN}/shipments`, body)
    expect(res.statusCode).toBe(400)
    expect(saveShipment).not.toHaveBeenCalled()
  })

  it('passes on the store side refusal (more than is left) as the form with its message', async () => {
    vi.mocked(saveShipment).mockResolvedValue({ ok: false, status: 400, errors: { lines: 'tooMany' } })
    const res = await post(`/t/purchaseorder/${TOKEN}/shipments`, await multipart({ mode: 'courier', carrier_name: 'C', [`qty_${L1}`]: '40' }))
    expect(res.statusCode).toBe(400)
    expect(res.body).toContain('more than is left to send')
  })

  it('corrects a shipment by its id and says what changed', async () => {
    vi.mocked(saveShipment).mockResolvedValue({ ok: true, id: SID, created: false, changed: ['tracking_number'] })
    vi.mocked(loadShipments).mockResolvedValue([shipment()] as any)
    const res = await post(`/t/purchaseorder/${TOKEN}/shipments/${SID}`, await multipart({ mode: 'courier', carrier_name: 'C', tracking_number: 'ZZ9', [`qty_${L1}`]: '4' }))
    expect(res.statusCode).toBe(303)
    expect(saveShipment).toHaveBeenCalledWith('po1', expect.anything(), { by: 'supplier' }, SID)
    expect(notifyStore).toHaveBeenCalledWith('changed', expect.objectContaining({ changed: ['tracking_number'] }))
  })

  it('calls a shipment off', async () => {
    vi.mocked(cancelShipment).mockResolvedValue({ ok: true })
    vi.mocked(loadShipments).mockResolvedValue([shipment({ cancelled_at: '2026-12-21T00:00:00Z' })] as any)
    const res = await post(`/t/purchaseorder/${TOKEN}/shipments/${SID}/cancel`, { payload: Buffer.from(''), type: 'application/x-www-form-urlencoded' })
    expect(res.statusCode).toBe(303)
    expect(res.headers.location).toBe(`/${TOKEN}?saved=cancelled#shipments`)
    expect(cancelShipment).toHaveBeenCalledWith('po1', SID, { by: 'supplier' })
  })

  it('refuses another site, another kind of document and an unknown order', async () => {
    const body = await multipart({ mode: 'courier', carrier_name: 'C', [`qty_${L1}`]: '1' })
    expect((await post(`/t/purchaseorder/${TOKEN}/shipments`, body, { origin: 'https://elsewhere.test' })).statusCode).toBe(403)
    expect((await post(`/t/invoice/${TOKEN}/shipments`, body)).statusCode).toBe(404)
    vi.mocked(loadPurchaseOrder).mockResolvedValue(null as any)
    expect((await post(`/t/purchaseorder/${TOKEN}/shipments`, body)).statusCode).toBe(404)
    expect(saveShipment).not.toHaveBeenCalled()
  })
})

describe('a post is checked before its body is read', () => {
  const OTHER = '00000000-0000-4000-8000-0000000000ee'
  const post = async (url: string, body: { payload: Buffer; type: string }, headers: Record<string, string> = {}) =>
    (await app()).inject({ method: 'POST', url, payload: body.payload, headers: { host: HOST, 'content-type': body.type, ...headers } })
  const big = async () => multipart({ mode: 'courier' }, [{ field: 'doc_invoice', name: 'big.pdf', bytes: new Uint8Array(4 * PO_SHIPMENT_LIMITS.docBytes + 2_000_000) }])

  it('an unknown order is refused without reading the body', async () => {
    expect((await post(`/t/purchaseorder/${OTHER}/shipments`, await big(), { origin: `http://${HOST}` })).statusCode).toBe(404)
    expect((await post(`/t/purchaseorder/${TOKEN}/shipments`, await big(), { origin: 'https://elsewhere.test' })).statusCode).toBe(403)
    expect(loadPurchaseOrder).not.toHaveBeenCalled()
  })

  it('a known order still refuses a body over the papers allowed', async () => {
    expect((await post(`/t/purchaseorder/${TOKEN}/shipments`, await big(), { origin: `http://${HOST}` })).statusCode).toBe(413)
    expect(saveShipment).not.toHaveBeenCalled()
  })
})

describe('GET a shipment paper', () => {
  it('serves it privately, never as a page', async () => {
    vi.mocked(readDocument).mockResolvedValue({ body: Buffer.from(PDF), type: 'application/pdf', name: 'inv.pdf' })
    const res = await (await app()).inject({ url: `/t/purchaseorder/${TOKEN}/shipments/${SID}/documents/${DID}`, headers: { host: HOST } })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['cache-control']).toBe('private, no-store')
    expect(readDocument).toHaveBeenCalledWith('po1', SID, DID)
  })

  it('404s when the paper is not of this order', async () => {
    vi.mocked(readDocument).mockResolvedValue(null)
    const res = await (await app()).inject({ url: `/t/purchaseorder/${TOKEN}/shipments/${SID}/documents/${DID}`, headers: { host: HOST } })
    expect(res.statusCode).toBe(404)
  })
})

describe('PoShipments outside India', () => {
  it('puts every value of a shipment at the end of its line, the note and the times too', async () => {
    const text = await docText('en')
    const html = renderToStaticMarkup(PoShipments({
        po: { status: 'partial' }, items: poData().items, token: TOKEN, text, india: true,
        state: { shipments: [shipment({ note: 'Three cartons' })] as any, today: '2026-12-20' },
        fmtDay: (d: string) => `day ${d}`, fmtTime: (t: string) => `time ${t}`, quantity: (n: number) => String(n),
      }) as any)
    const rows = [...html.matchAll(/<div class="([^"]*)"><dt class="[^"]*">([^<]*)<\/dt><dd class="([^"]*)">/g)]
    expect(rows.length).toBeGreaterThan(3)
    for (const [, row, , value] of rows) {
      expect(row).toContain('justify-between')
      expect(value).toContain('text-end')
    }
    expect(html).toMatch(/>Note<\/p><p class="[^"]*">Three cartons</)
    expect(html).toMatch(/<span class="shrink-0 whitespace-nowrap[^"]*">time 2026-12-20T10:00:00Z<\/span>/)
  })

  it('asks for no e-way bill and marks a shipment past its day as late', async () => {
    const text = await docText('en')
    const html = renderToStaticMarkup(PoShipments({
        po: { status: 'partial' }, items: poData().items, token: TOKEN, text, india: false,
        state: { shipments: [shipment({ expected_on: '2026-12-10', status: 'created' })] as any, today: '2026-12-20' },
        fmtDay: (d: string) => d, fmtTime: (t: string) => t, quantity: (n: number) => String(n),
      }) as any)
    expect(html).not.toContain('E-way bill')
    expect(html).toContain('Late')
    expect(html).toContain('id="ship-form"')
  })

  it('says everything is on its way once no line is left', async () => {
    const text = await docText('en')
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') } as any)
    const html = renderToStaticMarkup(PoShipments({
        po: { status: 'sent' }, items: poData().items, token: TOKEN, text, india: false,
        state: { shipments: [shipment({ items: [{ po_item_id: L1, quantity: '10' }] })] as any, today: '2026-12-20' },
        fmtDay: (d: string) => d, fmtTime: (t: string) => t, quantity: (n: number) => String(n),
      }) as any)
    expect(html).toContain('Every line of this order is on its way.')
    expect(html).not.toContain('id="ship-form"')
  })

  const unescape = (h: string) => h.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  it('shows a failed paper or call-off even when the form is gone, and errors of the whole post above the form', async () => {
    const text = await docText('en')
    const view = (state: Record<string, unknown>, items = [{ po_item_id: L1, quantity: '10' }]) => unescape(renderToStaticMarkup(PoShipments({
      po: { status: 'sent' }, items: poData().items, token: TOKEN, text, india: false,
      state: { shipments: [shipment({ items })] as any, today: '2026-12-20', ...state },
      fmtDay: (d: string) => d, fmtTime: (t: string) => t, quantity: (n: number) => String(n),
    }) as any))
    const all = text.t('shipments.errors.uploadFailed')
    expect(view({ saved: 'added', errors: { documents: 'uploadFailed' } })).toContain(all)
    expect(view({ errors: { form: 'alreadyReceived' } }, [{ po_item_id: L1, quantity: '4' }])).toContain(text.t('shipments.errors.alreadyReceived'))
  })
})
