import { randomUUID } from 'node:crypto'
import type pg from 'pg'
import { currentTenant, queryMany, queryOne, withTransaction } from '@jeffi/tenancy'
import {
  PO_SHIPMENT_LIMITS, PO_SHIPPABLE, checkPoShipmentLines, cleanFileName, isPoShipmentStatus, poLeftToShip, poShipmentErrors,
  poShipmentInput, sniffPoDocument, type PoShipmentDocKind, type PoShipmentInput, type PoShipmentStatus,
} from '@jeffi/api-contracts'
import { getPdf, putObject } from '../storage'

// A purchase order's shipments (po_shipments): written by the supplier on the order's page or by staff, through the
// same functions. Lines never exceed what is left to send; a shipment can be corrected until it is received.

export type Actor = { by: 'supplier' } | { by: 'staff'; adminId: string } | { by: 'system' }
type Fail = { ok: false; status: number; errors: Record<string, string> }
const fail = (status: number, key: string, field = 'form'): Fail => ({ ok: false, status, errors: { [field]: key } })

export interface PoShipment {
  id: string
  po_id: string
  seq: number
  mode: string
  carrier_name: string | null
  tracking_number: string | null
  tracking_url: string | null
  vehicle_number: string | null
  driver_name: string | null
  driver_phone: string | null
  eway_bill_no: string | null
  dispatched_on: string | null
  expected_on: string | null
  parcels: number | null
  weight_kg: string | null
  note: string | null
  status: PoShipmentStatus
  status_at: string | null
  needs_attention: boolean
  tracker_state: string | null
  created_by: 'supplier' | 'staff'
  received_at: string | null
  grn_id: string | null
  cancelled_at: string | null
  created_at: string
  updated_at: string
  items: Array<{ po_item_id: string; quantity: string }>
  documents: Array<{ id: string; kind: PoShipmentDocKind; file_name: string; content_type: string; size_bytes: number; uploaded_by: string; created_at: string }>
  events: Array<{ id: string; kind: string; status: string | null; location: string | null; note: string | null; happened_at: string; source: string; needs_attention: boolean }>
}

const COLS = `s.id, s.po_id, s.seq, s.mode, s.carrier_name, s.tracking_number, s.tracking_url, s.vehicle_number, s.driver_name, s.driver_phone,
  s.eway_bill_no, to_char(s.dispatched_on, 'YYYY-MM-DD') AS dispatched_on, to_char(s.expected_on, 'YYYY-MM-DD') AS expected_on, s.parcels,
  s.weight_kg, s.note, s.status, s.status_at, s.needs_attention, s.tracker_state, s.created_by, s.received_at, s.grn_id, s.cancelled_at,
  s.created_at, s.updated_at`

/** Every shipment of an order with its lines, papers and timeline, oldest first. */
export async function loadShipments(poId: string): Promise<PoShipment[]> {
  return queryMany<PoShipment>(
    `SELECT ${COLS},
       COALESCE((SELECT json_agg(json_build_object('po_item_id', i.po_item_id, 'quantity', i.quantity)) FROM po_shipment_items i WHERE i.shipment_id = s.id), '[]') AS items,
       COALESCE((SELECT json_agg(json_build_object('id', d.id, 'kind', d.kind, 'file_name', d.file_name, 'content_type', d.content_type,
                   'size_bytes', d.size_bytes, 'uploaded_by', d.uploaded_by, 'created_at', d.created_at) ORDER BY d.created_at)
                 FROM po_shipment_documents d WHERE d.shipment_id = s.id), '[]') AS documents,
       COALESCE((SELECT json_agg(json_build_object('id', e.id, 'kind', e.kind, 'status', e.status, 'location', e.location, 'note', e.note,
                   'happened_at', e.happened_at, 'source', e.source, 'needs_attention', e.needs_attention) ORDER BY e.happened_at DESC, e.created_at DESC)
                 FROM po_shipment_events e WHERE e.shipment_id = s.id), '[]') AS events
     FROM po_shipments s WHERE s.po_id = $1 ORDER BY s.seq`,
    [poId]
  )
}

export const loadShipment = async (poId: string, id: string) => (await loadShipments(poId)).find(s => s.id === id) ?? null

/** A line's ordered quantity in its purchase unit (lines keep pieces): what shipments count in. */
export const PURCHASE_QTY = `ROUND(quantity / COALESCE(NULLIF(purchase_unit_factor, 0), 1), 3)`
/** A line's ordered and received quantity in its purchase unit, for poLeftToShip. */
export const PURCHASE_LINES = `SELECT id, ${PURCHASE_QTY} AS quantity, ROUND(COALESCE(quantity_received, 0) / COALESCE(NULLIF(purchase_unit_factor, 0), 1), 3) AS received FROM purchase_order_items WHERE po_id = $1`

type PoRow = { id: string; status: string; po_number: string; supplier_id: string }

/** Reads the form (strings from the supplier's page, JSON from the admin): the input, or the errors by field. */
export function readShipmentInput(body: unknown): { ok: true; input: PoShipmentInput } | Fail {
  const r = poShipmentInput.safeParse(body)
  return r.success ? { ok: true, input: r.data } : { ok: false, status: 400, errors: poShipmentErrors(r.error.issues) }
}

const FIELDS = ['mode', 'carrier_name', 'tracking_number', 'tracking_url', 'vehicle_number', 'driver_name', 'driver_phone', 'eway_bill_no',
  'dispatched_on', 'expected_on', 'parcels', 'weight_kg', 'note'] as const

/** What a correction changed, for the timeline: field names, the lines when they moved. */
function changes(before: PoShipment, input: PoShipmentInput, lines: Array<{ po_item_id: string; quantity: number }>): string[] {
  const same = (a: unknown, b: unknown) => String(a ?? '') === String(b ?? '') || (a != null && b != null && Number(a) === Number(b) && !Number.isNaN(Number(a)))
  const out: string[] = FIELDS.filter(f => !same(before[f], input[f]))
  const was = new Map(before.items.map(i => [i.po_item_id, Number(i.quantity)]))
  if (lines.length !== was.size || lines.some(l => was.get(l.po_item_id) !== l.quantity)) out.push('lines')
  return out
}

/**
 * Adds a shipment (no id) or corrects one, in one transaction that holds the order: the order must still be open, the
 * shipment not received nor cancelled, and no line may carry more than is left after the other open shipments.
 */
export async function saveShipment(poId: string, input: PoShipmentInput, actor: Actor, id?: string | null): Promise<{ ok: true; id: string; created: boolean; changed: string[] } | Fail> {
  return withTransaction(async c => {
    const po = (await c.query<PoRow>(`SELECT id, status, po_number, supplier_id FROM purchase_orders WHERE id = $1 FOR UPDATE`, [poId])).rows[0]
    if (!po) return fail(404, 'notFound')
    if (!(PO_SHIPPABLE as readonly string[]).includes(po.status)) return fail(409, 'orderClosed')
    let before: PoShipment | null = null
    if (id) {
      before = (await c.query<PoShipment>(`SELECT ${COLS}, COALESCE((SELECT json_agg(json_build_object('po_item_id', i.po_item_id, 'quantity', i.quantity)) FROM po_shipment_items i WHERE i.shipment_id = s.id), '[]') AS items FROM po_shipments s WHERE s.id = $1 AND s.po_id = $2`, [id, poId])).rows[0] ?? null
      if (!before) return fail(404, 'notFound')
      if (before.received_at) return fail(409, 'alreadyReceived')
      if (before.cancelled_at) return fail(409, 'cancelled')
    }
    const ordered = (await c.query<{ id: string; quantity: string; received: string }>(PURCHASE_LINES, [poId])).rows
    const shipped = (
      await c.query<{ po_item_id: string; quantity: string }>(
        `SELECT i.po_item_id, i.quantity FROM po_shipment_items i JOIN po_shipments s ON s.id = i.shipment_id
          WHERE s.po_id = $1 AND s.cancelled_at IS NULL AND s.received_at IS NULL AND s.id IS DISTINCT FROM $2::uuid`,
        [poId, id ?? null]
      )
    ).rows
    const checked = checkPoShipmentLines(input.lines, poLeftToShip(ordered, shipped))
    if (!checked.ok) return fail(400, checked.key, 'lines')
    const values = FIELDS.map(f => input[f] ?? null)
    let sid = id ?? ''
    if (!before) {
      const seq = (await c.query<{ n: number }>(`SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM po_shipments WHERE po_id = $1`, [poId])).rows[0].n
      // Called-off ones count too: seq never goes back.
      if (seq > PO_SHIPMENT_LIMITS.perOrder) return fail(409, 'tooManyShipments')
      sid = (
        await c.query<{ id: string }>(
          `INSERT INTO po_shipments (po_id, seq, ${FIELDS.join(', ')}, created_by, created_by_admin_id)
           VALUES ($1, $2, ${FIELDS.map((_, i) => `$${i + 3}`).join(', ')}, $${FIELDS.length + 3}, $${FIELDS.length + 4}) RETURNING id`,
          [poId, seq, ...values, actor.by === 'staff' ? 'staff' : 'supplier', actor.by === 'staff' ? actor.adminId : null]
        )
      ).rows[0].id
    } else {
      // A new number or carrier needs a new tracker; a new expected day may be late again.
      const was = before
      const moved = (f: string) => String(was[f as keyof PoShipment] ?? '') !== String(input[f as keyof PoShipmentInput] ?? '')
      const resets = [
        ...(moved('tracking_number') || moved('carrier_name') ? ['tracker_state = NULL', 'tracker_id = NULL', 'tracker_reason = NULL'] : []),
        ...(moved('expected_on') ? ['late_notified_at = NULL'] : []),
      ].map(x => `, ${x}`).join('')
      await c.query(`UPDATE po_shipments SET ${FIELDS.map((f, i) => `${f} = $${i + 2}`).join(', ')}${resets}, updated_at = NOW() WHERE id = $1`, [sid, ...values])
      await c.query(`DELETE FROM po_shipment_items WHERE shipment_id = $1`, [sid])
    }
    for (const l of checked.lines) await c.query(`INSERT INTO po_shipment_items (shipment_id, po_item_id, quantity) VALUES ($1, $2, $3)`, [sid, l.po_item_id, l.quantity])
    const changed = before ? changes(before, input, checked.lines) : []
    if (!before || changed.length) await event(c, sid, { kind: before ? 'edited' : 'created', note: changed.join(', ') || null }, actor)
    return { ok: true, id: sid, created: !before, changed }
  })
}

const sourceOf = (a: Actor) => (a.by === 'staff' ? 'staff' : a.by === 'system' ? 'system' : 'supplier')

async function event(
  c: pg.PoolClient,
  shipmentId: string,
  e: { kind: string; status?: string | null; location?: string | null; note?: string | null; happenedAt?: string | null; needsAttention?: boolean; externalId?: string | null; source?: string },
  actor: Actor
): Promise<boolean> {
  const r = await c.query(
    `INSERT INTO po_shipment_events (shipment_id, kind, status, location, note, happened_at, source, external_id, admin_id, needs_attention)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, NOW()), $7, $8, $9, $10)
     ON CONFLICT (shipment_id, external_id) WHERE external_id IS NOT NULL DO NOTHING`,
    [shipmentId, e.kind, e.status ?? null, e.location ?? null, e.note ?? null, e.happenedAt ?? null, e.source ?? sourceOf(actor),
      e.externalId ?? null, actor.by === 'staff' ? actor.adminId : null, !!e.needsAttention]
  )
  return (r.rowCount ?? 0) > 0
}

/** Calls off a shipment that has not been received: its lines are free to send again. */
export async function cancelShipment(poId: string, id: string, actor: Actor): Promise<{ ok: true } | Fail> {
  return withTransaction(async c => {
    const s = (await c.query<{ received_at: string | null; cancelled_at: string | null }>(`SELECT received_at, cancelled_at FROM po_shipments WHERE id = $1 AND po_id = $2 FOR UPDATE`, [id, poId])).rows[0]
    if (!s) return fail(404, 'notFound')
    if (s.received_at) return fail(409, 'alreadyReceived')
    if (!s.cancelled_at) {
      await c.query(`UPDATE po_shipments SET cancelled_at = NOW(), updated_at = NOW() WHERE id = $1`, [id])
      await event(c, id, { kind: 'cancelled' }, actor)
    }
    return { ok: true }
  })
}

export interface StatusInput { status: string; happenedAt?: string | null; location?: string | null; note?: string | null; needsAttention?: boolean; externalId?: string | null }

/**
 * One status update (typed, or from the tracking aggregator with its event id, which lands once). The shipment's
 * status is then its latest status event by time, so a late-arriving older event changes nothing.
 */
export async function addStatus(poId: string, id: string, u: StatusInput, actor: Actor): Promise<{ ok: true; written: boolean; status: PoShipmentStatus; before: PoShipmentStatus } | Fail> {
  if (!isPoShipmentStatus(u.status)) return fail(400, 'pickStatus', 'status')
  const at = u.happenedAt ? new Date(u.happenedAt) : new Date()
  if (Number.isNaN(at.getTime()) || at.getTime() > Date.now() + 10 * 60_000) return fail(400, 'badDate', 'happened_at')
  const location = u.location?.trim().slice(0, PO_SHIPMENT_LIMITS.location) || null
  const note = u.note?.trim().slice(0, PO_SHIPMENT_LIMITS.note) || null
  return withTransaction(async c => {
    const s = (await c.query<{ status: PoShipmentStatus; cancelled_at: string | null }>(`SELECT status, cancelled_at FROM po_shipments WHERE id = $1 AND po_id = $2 FOR UPDATE`, [id, poId])).rows[0]
    if (!s) return fail(404, 'notFound')
    if (s.cancelled_at) return fail(409, 'cancelled')
    const written = await event(c, id, { kind: 'status', status: u.status, location, note, happenedAt: at.toISOString(), needsAttention: u.needsAttention, externalId: u.externalId }, actor)
    const latest = (await c.query<{ status: PoShipmentStatus; happened_at: string; needs_attention: boolean }>(
      `SELECT status, happened_at, needs_attention FROM po_shipment_events WHERE shipment_id = $1 AND kind = 'status' ORDER BY happened_at DESC, created_at DESC LIMIT 1`, [id]
    )).rows[0]
    if (latest) await c.query(`UPDATE po_shipments SET status = $2, status_at = $3, needs_attention = $4, updated_at = NOW() WHERE id = $1`, [id, latest.status, latest.happened_at, latest.needs_attention])
    return { ok: true, written, status: latest?.status ?? s.status, before: s.status }
  })
}

/** Ties a goods receipt to its shipment, inside the receipt's transaction; a shipment already received keeps its first. */
export async function markReceived(c: pg.PoolClient, poId: string, shipmentId: string, grnId: string): Promise<boolean> {
  const r = await c.query(
    `UPDATE po_shipments SET received_at = NOW(), grn_id = $3, updated_at = NOW() WHERE id = $1 AND po_id = $2 AND received_at IS NULL AND cancelled_at IS NULL`,
    [shipmentId, poId, grnId]
  )
  if (!r.rowCount) return false
  await c.query(`UPDATE grns SET shipment_id = $1 WHERE id = $2`, [shipmentId, grnId])
  await event(c, shipmentId, { kind: 'received' }, { by: 'system' })
  return true
}

/** Keeps one paper of a shipment: PDF or photo by its bytes, at most the size and count allowed, stored privately. */
export async function addDocument(
  poId: string, id: string, file: { name: string; bytes: Uint8Array; kind: string }, by: 'supplier' | 'staff'
): Promise<{ ok: true; id: string } | Fail> {
  if (!file.bytes.length) return fail(400, 'emptyFile', 'documents')
  if (file.bytes.length > PO_SHIPMENT_LIMITS.docBytes) return fail(413, 'fileTooBig', 'documents')
  const type = sniffPoDocument(file.bytes)
  if (!type) return fail(415, 'fileType', 'documents')
  const kind = ['invoice', 'lr', 'ewaybill'].includes(file.kind) ? file.kind : 'other'
  const s = await queryOne<{ received_at: string | null; cancelled_at: string | null; docs: number }>(
    `SELECT received_at, cancelled_at, (SELECT COUNT(*)::int FROM po_shipment_documents d WHERE d.shipment_id = s.id) AS docs FROM po_shipments s WHERE s.id = $1 AND s.po_id = $2`,
    [id, poId]
  )
  if (!s) return fail(404, 'notFound')
  if (s.cancelled_at || (by === 'supplier' && s.received_at)) return fail(409, s.cancelled_at ? 'cancelled' : 'alreadyReceived')
  if (s.docs >= PO_SHIPMENT_LIMITS.docsPerShipment) return fail(409, 'tooManyFiles', 'documents')
  const key = `po-shipments/${currentTenant()?.tenantId ?? 'platform'}/${poId}/${id}/${randomUUID()}.${type.ext}`
  await putObject(key, Buffer.from(file.bytes), type.type)
  const row = await queryOne<{ id: string }>(
    `INSERT INTO po_shipment_documents (shipment_id, kind, storage_key, file_name, content_type, size_bytes, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [id, kind, key, cleanFileName(file.name), type.type, file.bytes.length, by]
  )
  return { ok: true, id: row!.id }
}

/** A paper of this order's shipment, or null: the chain order → shipment → paper must hold. */
export async function readDocument(poId: string, shipmentId: string, docId: string): Promise<{ body: Buffer; type: string; name: string } | null> {
  const d = await queryOne<{ storage_key: string; content_type: string; file_name: string }>(
    `SELECT d.storage_key, d.content_type, d.file_name FROM po_shipment_documents d JOIN po_shipments s ON s.id = d.shipment_id
      WHERE d.id = $1 AND s.id = $2 AND s.po_id = $3`,
    [docId, shipmentId, poId]
  )
  if (!d) return null
  return { body: await getPdf(d.storage_key), type: d.content_type, name: d.file_name }
}

/** A paper's headers: shown in the browser for PDF and photos, never sniffed as something else. */
export const documentHeaders = (d: { type: string; name: string; body: Buffer }) => ({
  'content-type': d.type,
  'content-disposition': `inline; filename="${d.name.replace(/[^\x20-\x7e]/g, '_')}"`,
  'content-length': String(d.body.length),
  'x-content-type-options': 'nosniff',
  'cache-control': 'private, no-store',
  'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
})
