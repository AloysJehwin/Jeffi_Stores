import 'server-only'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { applyShipmentUpdate } from '@/lib/shipping/providers/apply-update'
import { MANUAL_PROVIDER_ID } from '@/lib/shipping/providers/manual'
import { SHIPMENT_STATUS_LABELS, isShipmentStatus, type ShipmentStatus } from '@/lib/shipping/shipment-status'
import { MAX_CARRIER_NAME, MAX_LOCATION, MAX_NOTE, MAX_TRACKING_NUMBER, cleanTrackingNumber, isTrackingUrl } from '@/lib/shipping/manual-carriers'
import type { Tracking } from '@/lib/shipping/tracking-types'

// Orders shipped with the merchant's own carrier (orders.shipping_provider = 'manual'): carrier, number and link sit on
// the order (courier_name, awb_number, tracking_url), status updates in order_tracking_updates. The latest update by
// time is applied through applyShipmentUpdate, so order status, delivered_at, mails and WhatsApp follow as for a
// courier, and orders.shipment_status mirrors it (fixing a wrong update can move it back; the order status never).

export type TrackingSource = 'merchant' | 'aggregator'

export interface TrackingUpdate {
  id: string
  status: ShipmentStatus
  location: string | null
  note: string | null
  happenedAt: string
  source: TrackingSource
  /** An exception the merchant has to act on: staff only, never in the shopper's tracking. */
  needsAttention: boolean
}

export interface TrackingUpdateInput {
  status: string
  happenedAt?: string | null
  location?: string | null
  note?: string | null
  needsAttention?: boolean | null
}

export interface ManualTrackingInput {
  carrier: string
  trackingNumber: string
  trackingUrl?: string | null
  shippedAt?: string | null
  createdByAdminId?: string | null
}

// key: an admin.api message (ownCarrier.*) the admin routes word in the caller's language.
type Fail = { ok: false; status: number; key: string; values?: Record<string, string | number> }
const fail = (status: number, key: string, values?: Record<string, string | number>): Fail => ({ ok: false, status, key, ...(values && { values }) })

/** Order statuses an own-carrier shipment can be added to (a shipped or delivered one: tracking added afterwards). */
export const MANUAL_SHIPPABLE = ['confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered']
const FUTURE_SLACK_MS = 10 * 60_000
// A return is asked for a delivered order only: its parcel stays delivered.
const AFTER_DELIVERY = ['return_requested', 'return_approved', 'return_received', 'return_rejected', 'returned']

// The codes the tracking widgets key on (a Delhivery StatusType).
const CODE: Record<ShipmentStatus, string> = {
  created: 'PP', picked_up: 'PU', in_transit: 'IT', out_for_delivery: 'OD', delivery_attempted: 'NDR',
  delivered: 'DL', rto_initiated: 'RTO', rto_in_transit: 'RTO-IT', rto_out_for_return: 'RTO-OT', rto_delivered: 'RTO-DL',
}

type OrderRef = { id: string; status: string; awb_number: string | null; shipping_provider: string | null }
type Latest = { id: string; status: ShipmentStatus; happened_at: Date | string }

export function hasManualTracking(o: { awb_number?: string | null; shipping_provider?: string | null } | null | undefined): boolean {
  return !!o?.awb_number && o.shipping_provider === MANUAL_PROVIDER_ID
}

const iso = (v: Date | string) => new Date(v).toISOString()
const oneLine = (v: string | null | undefined) => (v ?? '').trim().replace(/\s+/g, ' ') || null
const orderRef = (id: string) => queryOne<OrderRef>(`SELECT id, status, awb_number, shipping_provider FROM orders WHERE id = $1`, [id])
const latestUpdate = (orderId: string) =>
  queryOne<Latest>(`SELECT id, status, happened_at FROM order_tracking_updates WHERE order_id = $1 ORDER BY happened_at DESC, created_at DESC LIMIT 1`, [orderId])

/** A time no later than now (with a little clock slack); `fallback` when empty, null when invalid. */
function pastTime(v: string | null | undefined, fallback: Date): Date | null {
  if (!v) return fallback
  const d = new Date(v)
  return Number.isNaN(d.getTime()) || d.getTime() > Date.now() + FUTURE_SLACK_MS || d.getFullYear() < 2000 ? null : d
}

function cleanUpdate(
  u: TrackingUpdateInput,
  fallbackTime: Date
): { ok: true; status: ShipmentStatus; at: Date; location: string | null; note: string | null; needsAttention: boolean } | Fail {
  if (!isShipmentStatus(u.status)) return fail(400, 'ownCarrier.pickStatus')
  const at = pastTime(u.happenedAt, fallbackTime)
  if (!at) return fail(400, 'ownCarrier.updateInFuture')
  const location = oneLine(u.location)
  const note = u.note?.trim() || null
  if (location && location.length > MAX_LOCATION) return fail(400, 'ownCarrier.locationTooLong', { max: MAX_LOCATION })
  if (note && note.length > MAX_NOTE) return fail(400, 'ownCarrier.noteTooLong', { max: MAX_NOTE })
  return { ok: true, status: u.status, at, location, note, needsAttention: !!u.needsAttention }
}

/** Applies the latest update when it changed (forward moves and notices only), then mirrors it to shipment_status. */
async function settle(orderId: string, before: Latest | null): Promise<string | null> {
  const after = await latestUpdate(orderId)
  let orderStatus: string | null = null
  if (after && (after.id !== before?.id || after.status !== before?.status)) {
    orderStatus = (await applyShipmentUpdate(orderId, { shipmentStatus: after.status, statusDateTime: iso(after.happened_at) })).orderStatus
  }
  await query(
    `UPDATE orders SET shipment_status = $2, updated_at = NOW() WHERE id = $1 AND shipping_provider = $3 AND shipment_status IS DISTINCT FROM $2`,
    [orderId, after?.status ?? 'created', MANUAL_PROVIDER_ID]
  )
  // A delivered order's delivery date, and so its days to return, follows its latest "Delivered" entry when that is
  // corrected, or deleted and written anew; nobody is told again.
  await query(
    `UPDATE orders o SET delivered_at = d.happened_at, updated_at = NOW()
       FROM (SELECT happened_at FROM order_tracking_updates WHERE order_id = $1 AND status = 'delivered' ORDER BY happened_at DESC, created_at DESC LIMIT 1) d
      WHERE o.id = $1 AND o.status = 'delivered' AND o.delivered_at IS DISTINCT FROM d.happened_at`,
    [orderId]
  )
  return orderStatus
}

/**
 * Records one status update of an own-carrier shipment, typed by the merchant or sent by a tracking aggregator, and
 * applies it like a courier's when it is the latest. An aggregator passes its event id: the same event lands once.
 */
export async function recordTrackingUpdate(
  orderId: string,
  input: TrackingUpdateInput & { source: TrackingSource; externalId?: string | null; createdByAdminId?: string | null }
): Promise<{ ok: true; id: string | null; orderStatus: string | null } | Fail> {
  const order = await orderRef(orderId)
  if (!order) return fail(404, 'orderNotFound')
  if (!hasManualTracking(order)) return fail(409, 'ownCarrier.noTrackingYet')
  const u = cleanUpdate(input, new Date())
  if (!u.ok) return u
  const before = await latestUpdate(orderId)
  // created_by: only a store admin's id (a controller member or a token has none in admins).
  const row = await queryOne<{ id: string }>(
    `INSERT INTO order_tracking_updates (order_id, status, location, note, happened_at, source, external_id, created_by_admin_id, needs_attention)
     VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT a.id FROM admins a WHERE a.id::text = $8), $9)
     ON CONFLICT (order_id, external_id) WHERE external_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [orderId, u.status, u.location, u.note, u.at.toISOString(), input.source, input.externalId || null, input.createdByAdminId || null, u.needsAttention]
  )
  if (!row) return { ok: true, id: null, orderStatus: null }
  return { ok: true, id: row.id, orderStatus: await settle(orderId, before) }
}

/** Fixes an update (any field left out keeps its value), then re-applies the timeline. */
export async function editTrackingUpdate(orderId: string, updateId: string, input: Partial<TrackingUpdateInput>): Promise<{ ok: true } | Fail> {
  const order = await orderRef(orderId)
  if (!order) return fail(404, 'orderNotFound')
  if (!hasManualTracking(order)) return fail(409, 'ownCarrier.noOwnTracking')
  const current = await queryOne<{ status: string; location: string | null; note: string | null; happened_at: Date | string; needs_attention: boolean }>(
    `SELECT status, location, note, happened_at, needs_attention FROM order_tracking_updates WHERE id = $1 AND order_id = $2`,
    [updateId, orderId]
  )
  if (!current) return fail(404, 'ownCarrier.updateNotFound')
  const u = cleanUpdate(
    {
      status: input.status ?? current.status,
      happenedAt: input.happenedAt ?? null,
      location: input.location !== undefined ? input.location : current.location,
      note: input.note !== undefined ? input.note : current.note,
      needsAttention: input.needsAttention ?? current.needs_attention,
    },
    new Date(current.happened_at)
  )
  if (!u.ok) return u
  const before = await latestUpdate(orderId)
  await query(
    `UPDATE order_tracking_updates SET status = $3, location = $4, note = $5, happened_at = $6, needs_attention = $7, updated_at = NOW() WHERE id = $1 AND order_id = $2`,
    [updateId, orderId, u.status, u.location, u.note, u.at.toISOString(), u.needsAttention]
  )
  await settle(orderId, before)
  return { ok: true }
}

export async function deleteTrackingUpdate(orderId: string, updateId: string): Promise<{ ok: true } | Fail> {
  const order = await orderRef(orderId)
  if (!order) return fail(404, 'orderNotFound')
  if (!hasManualTracking(order)) return fail(409, 'ownCarrier.noOwnTracking')
  const before = await latestUpdate(orderId)
  const res = await query(`DELETE FROM order_tracking_updates WHERE id = $1 AND order_id = $2`, [updateId, orderId])
  if (!res.rowCount) return fail(404, 'ownCarrier.updateNotFound')
  await settle(orderId, before)
  return { ok: true }
}

// After a save, a store abroad with Ship24 connected registers the number for automatic updates, in the background: a
// failure never undoes the save (lib/shipping/aggregators/tracker.ts keeps its state). Loaded only when needed.
function trackLater(orderId: string): void {
  void import('@/lib/shipping/aggregators/tracker').then(m => m.registerShip24TrackerLater(orderId)).catch(() => {})
}

/**
 * Marks an order shipped with the merchant's own carrier, or corrects the carrier, number and link of one that is.
 * The first time it also records the hand-over (picked up at shippedAt), which moves the order to shipped.
 */
export async function setManualTracking(orderId: string, input: ManualTrackingInput): Promise<{ ok: true; created: boolean } | Fail> {
  const carrier = oneLine(input.carrier)
  const number = cleanTrackingNumber(input.trackingNumber ?? '')
  const url = input.trackingUrl?.trim() || null
  if (!carrier || carrier.length > MAX_CARRIER_NAME) return fail(400, 'ownCarrier.carrierRequired', { max: MAX_CARRIER_NAME })
  if (!number || number.length > MAX_TRACKING_NUMBER) return fail(400, 'ownCarrier.numberRequired', { max: MAX_TRACKING_NUMBER })
  if (url && (url.length > 1000 || !isTrackingUrl(url))) return fail(400, 'ownCarrier.badLink')
  const order = await orderRef(orderId)
  if (!order) return fail(404, 'orderNotFound')

  if (hasManualTracking(order)) {
    await query(`UPDATE orders SET awb_number = $2, courier_name = $3, tracking_url = $4, updated_at = NOW() WHERE id = $1`, [orderId, number, carrier, url])
    trackLater(orderId)
    return { ok: true, created: false }
  }
  if (order.awb_number) return fail(409, 'ownCarrier.hasCourier')
  if (!MANUAL_SHIPPABLE.includes(order.status)) return fail(409, 'ownCarrier.notShippable')
  const shippedAt = pastTime(input.shippedAt, new Date())
  if (!shippedAt) return fail(400, 'ownCarrier.shippedInFuture')
  if (order.status === 'confirmed') {
    const stop = await (await import('@/lib/orders/placement')).startProcessing(orderId)
    if (stop) return fail(409, `startProcessing.${stop.why}`, stop.values)
  }

  // Updates left from an earlier own-carrier shipment (cleared by a return) belong to that one.
  await query(`DELETE FROM order_tracking_updates WHERE order_id = $1`, [orderId])
  const set = await query(
    `UPDATE orders SET awb_number = $2, courier_name = $3, tracking_url = $4, shipping_provider = $5, shipment_status = 'created', updated_at = NOW()
     WHERE id = $1 AND awb_number IS NULL`,
    [orderId, number, carrier, url, MANUAL_PROVIDER_ID]
  )
  if (!set.rowCount) return fail(409, 'ownCarrier.orderChanged')
  const first = await recordTrackingUpdate(orderId, {
    status: 'picked_up', happenedAt: shippedAt.toISOString(), source: 'merchant', createdByAdminId: input.createdByAdminId,
  })
  if (!first.ok) return first
  trackLater(orderId)
  return { ok: true, created: true }
}

/** Takes the own-carrier tracking off an order, updates included. The order status stays as it is. */
export async function removeManualTracking(orderId: string): Promise<{ ok: true } | Fail> {
  const order = await orderRef(orderId)
  if (!order) return fail(404, 'orderNotFound')
  if (!hasManualTracking(order)) return fail(409, 'ownCarrier.noOwnTracking')
  await query(`DELETE FROM order_tracking_updates WHERE order_id = $1`, [orderId])
  await query(
    `UPDATE orders SET awb_number = NULL, courier_name = NULL, tracking_url = NULL, shipment_status = NULL, shipping_provider = DEFAULT, updated_at = NOW()
     WHERE id = $1`,
    [orderId]
  )
  return { ok: true }
}

/** An order's updates, newest first. */
export async function listTrackingUpdates(orderId: string): Promise<TrackingUpdate[]> {
  const rows = await queryMany<{
    id: string; status: ShipmentStatus; location: string | null; note: string | null; happened_at: Date | string; source: TrackingSource; needs_attention: boolean
  }>(
    `SELECT id, status, location, note, happened_at, source, needs_attention FROM order_tracking_updates WHERE order_id = $1 ORDER BY happened_at DESC, created_at DESC`,
    [orderId]
  )
  return rows.map(r => ({
    id: r.id, status: r.status, location: r.location, note: r.note, happenedAt: iso(r.happened_at), source: r.source, needsAttention: !!r.needs_attention,
  }))
}

/**
 * An own-carrier order set to Delivered by hand: its timeline says so too, and shipment_status follows, so the export,
 * the shopper's page and a later return agree. The order status is already set, so nothing is applied again (no second mail).
 */
export async function markManualDelivered(orderId: string, adminId?: string | null): Promise<void> {
  const order = await queryOne<{ awb_number: string | null; shipping_provider: string | null; delivered_at: Date | string | null }>(
    `SELECT awb_number, shipping_provider, delivered_at FROM orders WHERE id = $1`,
    [orderId]
  )
  if (!hasManualTracking(order)) return
  const latest = await latestUpdate(orderId)
  if (latest?.status !== 'delivered') {
    // Never before the last update, or that one would stay the latest.
    const at = Math.max(new Date(order!.delivered_at ?? Date.now()).getTime(), latest ? new Date(latest.happened_at).getTime() : 0)
    await query(
      `INSERT INTO order_tracking_updates (order_id, status, happened_at, source, created_by_admin_id)
       VALUES ($1, 'delivered', $2, 'merchant', (SELECT a.id FROM admins a WHERE a.id::text = $3))`,
      [orderId, new Date(at).toISOString(), adminId || null]
    )
  }
  await query(
    `UPDATE orders SET shipment_status = 'delivered', updated_at = NOW() WHERE id = $1 AND shipping_provider = $2 AND shipment_status IS DISTINCT FROM 'delivered'`,
    [orderId, MANUAL_PROVIDER_ID]
  )
}

/** An own-carrier shipment in the shape courier tracking has (scans newest first), with its carrier and link. */
export async function manualTracking(orderId: string): Promise<Tracking | null> {
  const [order, updates] = await Promise.all([
    queryOne<{
      awb_number: string | null; courier_name: string | null; tracking_url: string | null; shipment_status: string | null; edd: string | null
      shipped_at: Date | string | null; status: string | null; delivered_at: Date | string | null
    }>(
      `SELECT awb_number, courier_name, tracking_url, shipment_status, to_char(estimated_delivery_date, 'YYYY-MM-DD') AS edd, shipped_at, status, delivered_at
         FROM orders WHERE id = $1`,
      [orderId]
    ),
    listTrackingUpdates(orderId),
  ])
  if (!order?.awb_number) return null
  const latest = updates[0]
  const tracked: ShipmentStatus = latest?.status ?? (isShipmentStatus(order.shipment_status) ? order.shipment_status : 'created')
  // An order marked delivered by its status (or in a return since), with no update saying so, reads delivered rather
  // than its last update.
  const byStatus = (order.status === 'delivered' || AFTER_DELIVERY.includes(order.status ?? '')) && tracked !== 'delivered'
  const deliveredAt = byStatus && order.delivered_at ? iso(order.delivered_at) : null
  const status: ShipmentStatus = byStatus ? 'delivered' : tracked
  const pickedUp = [...updates].reverse().find(u => u.status === 'picked_up')?.happenedAt ?? (order.shipped_at ? iso(order.shipped_at) : null)
  const scans = updates.map(u => ({
    date: u.happenedAt, location: u.location, activity: SHIPMENT_STATUS_LABELS[u.status].en, instructions: u.note, scanType: CODE[u.status], status: u.status,
  }))
  return {
    awb: order.awb_number,
    status: SHIPMENT_STATUS_LABELS[status].en,
    statusType: CODE[status],
    shipmentStatus: status,
    statusDateTime: byStatus ? deliveredAt : (latest?.happenedAt ?? null),
    instructions: byStatus ? null : (latest?.note ?? null),
    pickUpDate: pickedUp,
    expectedDelivery: status === 'delivered' || status.startsWith('rto') ? null : order.edd,
    origin: null,
    destination: null,
    scans: deliveredAt
      ? [{ date: deliveredAt, location: null, activity: SHIPMENT_STATUS_LABELS.delivered.en, instructions: null, scanType: CODE.delivered, status: 'delivered' }, ...scans]
      : scans,
    carrier: order.courier_name,
    trackingUrl: order.tracking_url,
    manual: true,
  }
}
