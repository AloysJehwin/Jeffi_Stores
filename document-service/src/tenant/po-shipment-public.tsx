import type { FastifyReply, FastifyRequest } from 'fastify'
import { renderToStaticMarkup } from 'react-dom/server'
import { gtagHeadSnippet, PO_SHIPMENT_LIMITS, sniffPoDocument } from '@jeffi/api-contracts'
import { zonedToday } from '@jeffi/i18n'
import { docText, documentLocale } from '../lib/doc-text'
import { getStoreRegion } from '../lib/store-region'
import { addDocument, cancelShipment, documentHeaders, loadShipments, readDocument, readShipmentInput, saveShipment } from '../lib/po-shipments'
import { notifyStore } from '../lib/po-shipment-notify'
import PurchaseOrderView from './views/PurchaseOrderView'
import type { ShippingState } from './views/PoShipments'
import type { ShipForm } from './views/PoShipmentForm'
import { page, storeTagId } from './page'

// The supplier's side of a purchase order's shipments, on the order's own page (its link is the only key, as for the
// page itself): add a shipment with its papers, correct it until received, call it off, open a paper. Every write names
// the order by its token and the shipment by an id that must belong to that order.

type PoData = { po: any; items: any[]; grns: any[]; settings: Record<string, string> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DOC_FIELDS = ['invoice', 'lr', 'ewaybill', 'other'] as const
/** Papers one post can carry: one per field. */
export const DOC_FIELDS_COUNT = DOC_FIELDS.length

export async function shippingState(poId: string, extra: Partial<ShippingState> = {}): Promise<ShippingState> {
  const today = zonedToday((await getStoreRegion()).timeZone)
  return { shipments: await loadShipments(poId), today, ...extra }
}

/** The whole purchase order page, with its shipments. */
export async function purchaseOrderPage(data: PoData, shipping: ShippingState): Promise<string> {
  const token = String(data.po.view_token)
  const text = await docText(documentLocale(data.po))
  const region = await getStoreRegion()
  const el = <PurchaseOrderView po={data.po} items={data.items} settings={data.settings} token={token} grns={data.grns} text={text} region={region} shipping={shipping} />
  const tagId = await storeTagId()
  const head = tagId ? gtagHeadSnippet(tagId, { contentGroup: 'documents', event: { name: 'view_document', params: { document_type: 'purchaseorder' } } }) : ''
  return page(`${text.t('page.title.purchaseorder')} ${data.po.po_number ?? ''}`, renderToStaticMarkup(el), head, text.locale)
}

/** What the browser posted: fields as text, files as bytes. Null when it is not a form. */
export async function readForm(req: FastifyRequest): Promise<{ fields: ShipForm; files: Array<{ field: string; name: string; bytes: Uint8Array }> } | null> {
  const type = String(req.headers['content-type'] ?? '')
  if (!/^(multipart\/form-data|application\/x-www-form-urlencoded)/i.test(type) || req.body == null) return null
  const form = await new Response(req.body as BodyInit, { headers: { 'content-type': type } }).formData().catch(() => null)
  if (!form) return null
  const fields: ShipForm = {}
  const files: Array<{ field: string; name: string; bytes: Uint8Array }> = []
  for (const [k, v] of form.entries()) {
    if (typeof v === 'string') fields[k] = v.slice(0, 2000)
    else if (v.size > 0) files.push({ field: k, name: v.name, bytes: new Uint8Array(await v.arrayBuffer()) })
  }
  return { fields, files }
}

/** The form's fields as the shared input: one line per qty_<line id> of this order. */
export function formInput(fields: ShipForm, lineIds: string[]) {
  const lines = lineIds.filter(id => fields[`qty_${id}`] != null && fields[`qty_${id}`].trim() !== '').map(id => ({ po_item_id: id, quantity: fields[`qty_${id}`].trim().replace(',', '.') }))
  const { mode, carrier_name, tracking_number, tracking_url, vehicle_number, driver_name, driver_phone, eway_bill_no, dispatched_on, expected_on, parcels, weight_kg, note } = fields
  return { mode, carrier_name, tracking_number, tracking_url, vehicle_number, driver_name, driver_phone, eway_bill_no, dispatched_on, expected_on, parcels, weight_kg, note, lines }
}

/** Papers checked before anything is saved: kind from the field, type from the bytes, size and count within limits. */
export function checkFiles(files: Array<{ field: string; name: string; bytes: Uint8Array }>): { ok: true; docs: Array<{ kind: string; name: string; bytes: Uint8Array }> } | { ok: false; key: string } {
  const docs = files.filter(f => f.field.startsWith('doc_')).map(f => ({ kind: f.field.slice(4), name: f.name, bytes: f.bytes }))
  if (docs.length > DOC_FIELDS.length) return { ok: false, key: 'tooManyFiles' }
  for (const d of docs) {
    if (!(DOC_FIELDS as readonly string[]).includes(d.kind)) return { ok: false, key: 'fileType' }
    if (d.bytes.length > PO_SHIPMENT_LIMITS.docBytes) return { ok: false, key: 'fileTooBig' }
    if (!sniffPoDocument(d.bytes)) return { ok: false, key: 'fileType' }
  }
  return { ok: true, docs }
}

/** A post from another site is refused: when the browser names an origin, it must be this page's host. */
export function sameOrigin(req: FastifyRequest): boolean {
  const origin = req.headers.origin
  if (!origin || origin === 'null') return !origin
  const fwd = req.headers['x-forwarded-host']
  const host = String((Array.isArray(fwd) ? fwd[0] : fwd) || req.headers.host || '')
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

const again = async (reply: FastifyReply, data: PoData, status: number, extra: Partial<ShippingState>) =>
  reply.code(status).type('text/html; charset=utf-8').send(await purchaseOrderPage(data, await shippingState(data.po.id, extra)))

const backTo = (reply: FastifyReply, data: PoData, saved: string) =>
  reply.code(303).header('location', `/${encodeURIComponent(String(data.po.view_token))}?saved=${saved}#shipments`).header('cache-control', 'no-store').send()

/** Adds a shipment (no id) or corrects one. */
export async function postShipment(req: FastifyRequest, reply: FastifyReply, data: PoData, shipmentId: string | null) {
  if (shipmentId && !UUID.test(shipmentId)) return reply.code(404).send({ error: 'not_found' })
  const form = await readForm(req)
  if (!form) return reply.code(400).send({ error: 'bad_request' })
  const values = form.fields
  const parsed = readShipmentInput(formInput(values, data.items.map(i => i.id)))
  if (!parsed.ok) return again(reply, data, 400, { values, errors: parsed.errors, editId: shipmentId })
  const files = checkFiles(form.files)
  if (!files.ok) return again(reply, data, 400, { values, errors: { documents: files.key }, editId: shipmentId })
  const r = await saveShipment(data.po.id, parsed.input, { by: 'supplier' }, shipmentId)
  if (!r.ok) return again(reply, data, r.status, { values, errors: r.errors, editId: shipmentId })
  let failed = false
  for (const d of files.docs) {
    const up = await addDocument(data.po.id, r.id, d, 'supplier').catch(() => null)
    if (!up?.ok) failed = true
  }
  const seq = (await loadShipments(data.po.id)).find(s => s.id === r.id)?.seq ?? 0
  if (r.created || r.changed.length || files.docs.length) {
    void notifyStore(r.created ? 'sent' : 'changed', { poId: data.po.id, poNumber: data.po.po_number, supplierName: data.po.supplier_name, shipmentId: r.id, seq, expectedOn: parsed.input.expected_on, changed: r.changed })
  }
  if (failed) return again(reply, data, 200, { saved: r.created ? 'added' : 'changed', errors: { documents: 'uploadFailed' } })
  return backTo(reply, data, r.created ? 'added' : 'changed')
}

export async function postCancel(reply: FastifyReply, data: PoData, shipmentId: string) {
  if (!UUID.test(shipmentId)) return reply.code(404).send({ error: 'not_found' })
  const r = await cancelShipment(data.po.id, shipmentId, { by: 'supplier' })
  if (!r.ok) return again(reply, data, r.status, { errors: r.errors })
  const seq = (await loadShipments(data.po.id)).find(s => s.id === shipmentId)?.seq ?? 0
  void notifyStore('changed', { poId: data.po.id, poNumber: data.po.po_number, supplierName: data.po.supplier_name, shipmentId, seq })
  return backTo(reply, data, 'cancelled')
}

export async function getDocument(reply: FastifyReply, data: PoData, shipmentId: string, docId: string) {
  if (!UUID.test(shipmentId) || !UUID.test(docId)) return reply.code(404).send({ error: 'not_found' })
  const d = await readDocument(data.po.id, shipmentId, docId)
  if (!d) return reply.code(404).send({ error: 'not_found' })
  return reply.headers(documentHeaders(d)).send(d.body)
}
