import { query, queryMany } from '@/lib/shared/db'
import type { MarketplaceAdapter, OrderActionResult } from './adapter'
import type { ActionRequest, ActionSpec, FulfilmentAction } from './fulfilment-contract'
import { availabilityMoved } from './order-state'
import { pushStockAfterOrderEvent } from './stock'
import { upsertMarketplaceOrder, type UpsertOutcome } from './upsert'
import { CHANNEL_LABEL, type Logistics, type MarketplaceMode, type MarketStatus, type OrderChannel, type ShipmentInfo } from './types'

// Fulfilment actions from the orders queue and order page: the marketplace is told first (unless the
// admin records a step already done on the portal), then the result goes through the same upsert as a
// pushed event (stock moves with it, tracking lands in marketplace_shipments).

export const QUEUE_ACTIONS = ['accept', 'reject', 'pack', 'ready_to_dispatch', 'ship', 'mark_delivered'] as const
export type QueueAction = FulfilmentAction

export const ACTION_VERB: Record<QueueAction, string> = {
  accept: 'Accepted',
  reject: 'Rejected',
  pack: 'Packed',
  ready_to_dispatch: 'Marked ready to dispatch',
  ship: 'Shipped',
  mark_delivered: 'Marked delivered',
}

const STATUS_AFTER: Record<QueueAction, MarketStatus> = {
  accept: 'accepted',
  reject: 'rejected',
  pack: 'packed',
  ready_to_dispatch: 'ready_to_dispatch',
  ship: 'shipped',
  mark_delivered: 'delivered',
}

/** Statuses an action can start from. Self-ship orders ship with our courier (ship, mark delivered);
 * marketplace-logistics orders move on the courier's pickup, so ship is not offered. FBA orders
 * are Amazon's to fulfil: nothing here. Amazon orders arrive already accepted. */
function startsFrom(action: QueueAction, channel: OrderChannel, logistics: Logistics): MarketStatus[] {
  if (logistics === 'fba') return []
  const self = logistics === 'self'
  switch (action) {
    // An eBay order is binding once paid, and unpaid it can't be accepted; eBay takes cancelling with a reason, not a reject.
    case 'accept':
      return channel === 'amazon' || channel === 'ebay' ? [] : ['created']
    case 'reject':
      return channel === 'ebay' ? [] : channel === 'amazon' ? ['accepted'] : ['created', 'accepted']
    case 'pack':
      return self || channel === 'amazon' ? [] : ['accepted']
    case 'ready_to_dispatch':
      // Myntra's ready-to-ship needs the tracking number that packing returns.
      return self ? [] : channel === 'amazon' ? ['accepted'] : channel === 'myntra' ? ['packed'] : ['accepted', 'packed']
    case 'ship':
      return self ? ['accepted', 'packed', 'ready_to_dispatch'] : []
    case 'mark_delivered':
      return self ? ['shipped'] : []
  }
}

const ORDER: QueueAction[] = ['accept', 'pack', 'ready_to_dispatch', 'ship', 'mark_delivered', 'reject']

/** The actions a row offers now, with what each needs. Shared by the queue rows and the order page. */
export function actionSpecs(row: { channel: OrderChannel; status: MarketStatus; logistics: Logistics; mode?: MarketplaceMode | null }): ActionSpec[] {
  const live = row.mode !== 'mock'
  const portalOnly = row.channel === 'myntra' || row.channel === 'ajio'
  // AJIO has no seller API: outside mock every step only records what was done on Seller Central.
  const recordOnly = row.channel === 'ajio' && live
  const out: ActionSpec[] = []
  for (const action of ORDER) {
    if (!startsFrom(action, row.channel, row.logistics).includes(row.status)) continue
    const name = CHANNEL_LABEL[row.channel]
    const spec: ActionSpec = { action, label: '', needs: [] }
    switch (action) {
      case 'accept':
        spec.label = 'Accept'
        break
      case 'pack':
        spec.label = 'Pack and get label'
        if (row.channel === 'myntra') spec.hint = 'Myntra creates the packet and gives the courier and tracking number. If you raise your own Myntra invoices, pack on the Partner Portal and record it here.'
        break
      case 'ready_to_dispatch':
        spec.label = row.channel === 'amazon' ? 'Schedule pickup' : 'Ready to dispatch'
        if (row.channel === 'amazon') {
          spec.needs = ['packet', 'pickupSlot']
          spec.hint = 'Easy Ship: enter the packed size and pick a pickup slot; Amazon then gives the label.'
        }
        break
      case 'ship':
        spec.label = 'Ship with tracking'
        spec.needs = ['tracking']
        if (portalOnly && live) {
          spec.manualOnly = true
          spec.hint = `Ship it on the ${name} portal, then record the tracking here.`
        }
        break
      case 'mark_delivered':
        spec.label = 'Mark delivered'
        if (live && (portalOnly || row.channel === 'amazon')) {
          spec.manualOnly = true
          spec.hint = `${name} has no delivery call; record it here once the parcel is delivered.`
        }
        break
      case 'reject':
        spec.label = 'Reject'
        spec.needs = ['reason']
        if (row.channel === 'amazon' && live) {
          spec.manualOnly = true
          spec.hint = 'Cancel the order on Seller Central, then record it here.'
        }
        break
    }
    if (recordOnly) {
      if (action === 'pack') spec.label = 'Mark packed'
      spec.manualOnly = true
      spec.hint = 'Do this on AJIO Seller Central, then record it here.'
    }
    out.push(spec)
  }
  return out
}

export interface ActionTarget {
  id: string
  channel: OrderChannel
  logistics: Logistics
  external_order_id: string
  order_id: string | null
  status: MarketStatus
  currency: string | null
  raw: unknown
  line_ids: string[]
  line_tax_rates?: Record<string, number> | null
  packet_id: string | null
  tracking_number: string | null
}

/** Rows to act on; `channel` null loads across channels (the cross-channel queue). */
export async function loadActionTargets(channel: OrderChannel | null, ids: string[]): Promise<ActionTarget[]> {
  if (!ids.length) return []
  return queryMany<ActionTarget>(
    `SELECT mo.id, mo.channel, mo.logistics, mo.external_order_id, mo.order_id, mo.status, mo.currency, mo.raw,
            COALESCE(array_agg(DISTINCT i.external_line_id) FILTER (WHERE i.id IS NOT NULL AND COALESCE(i.status, '') NOT IN ('cancelled', 'rejected')), '{}') AS line_ids,
            jsonb_object_agg(i.external_line_id, p.gst_percentage::float8) FILTER (WHERE p.gst_percentage IS NOT NULL) AS line_tax_rates,
            max(s.packet_id) AS packet_id, max(s.tracking_number) AS tracking_number
       FROM marketplace_orders mo
       LEFT JOIN marketplace_order_items i ON i.marketplace_order_id = mo.id
       LEFT JOIN products p ON p.id = i.product_id
       LEFT JOIN LATERAL (SELECT packet_id, tracking_number FROM marketplace_shipments ms WHERE ms.marketplace_order_id = mo.id ORDER BY ms.created_at DESC LIMIT 1) s ON true
      WHERE ($1::text IS NULL OR mo.channel = $1) AND mo.id = ANY($2::uuid[])
      GROUP BY mo.id`,
    [channel, ids]
  )
}

type ActionInput = Pick<ActionRequest, 'reason' | 'packet' | 'tracking' | 'pickupSlotId' | 'manual'>

export function actionProblem(t: Pick<ActionTarget, 'status'> & Partial<Pick<ActionTarget, 'channel' | 'logistics'>>, action: QueueAction, reason?: string | null, input: ActionInput = {}): string | null {
  const channel = t.channel ?? 'flipkart'
  const logistics = t.logistics ?? 'marketplace'
  if (logistics === 'fba') return `${CHANNEL_LABEL[channel]} fulfils this order from its warehouse; there is nothing to do here.`
  if (action === 'reject' && (reason ?? '').trim().length < 3) return 'Give a reason for rejecting.'
  if (!startsFrom(action, channel, logistics).includes(t.status)) {
    if (action === 'ship' && logistics !== 'self') return `${CHANNEL_LABEL[channel]}'s courier ships this order; it can't be shipped here.`
    if (action === 'mark_delivered' && logistics !== 'self') return `${CHANNEL_LABEL[channel]}'s courier delivers this order; it can't be marked delivered here.`
    return `This order is ${t.status.replace(/_/g, ' ')}; it can't be ${ACTION_VERB[action].toLowerCase()} now.`
  }
  if (action === 'ship') {
    const trk = input.tracking
    if (!trk?.courier?.trim() || !trk.trackingNumber?.trim()) return 'Enter the courier and tracking number.'
  }
  if (action === 'ready_to_dispatch' && channel === 'amazon' && !input.manual) {
    const p = input.packet
    if (!p || !(p.weightGrams && p.lengthCm && p.breadthCm && p.heightCm)) return 'Enter the packed weight and size.'
    if (!input.pickupSlotId) return 'Pick a pickup slot.'
  }
  return null
}

export interface ActionResult extends UpsertOutcome {
  shipment: ShipmentInfo | null
  message?: string
}

const hasShipment = (s?: ShipmentInfo | null): s is ShipmentInfo => !!s && !!(s.packetId || s.trackingNumber || s.pickupSlotStart || s.shipConfirmedAt || s.docReportRef)

async function callAdapter(adapter: MarketplaceAdapter, t: ActionTarget, input: ActionInput & { action: QueueAction }, reason: string | undefined, now: Date): Promise<OrderActionResult> {
  const lineIds = t.line_ids.length ? t.line_ids : undefined
  if (input.action === 'ship') {
    if (!adapter.shipOrder) throw new Error(`${CHANNEL_LABEL[t.channel]} has no ship call here: ship it on its portal and record it with "already done".`)
    return adapter.shipOrder({ externalOrderId: t.external_order_id, lineIds, tracking: input.tracking!, logistics: t.logistics })
  }
  if (input.action === 'mark_delivered') {
    if (!adapter.markDelivered) throw new Error(`${CHANNEL_LABEL[t.channel]} has no delivery call here: record it with "already done".`)
    return adapter.markDelivered({ externalOrderId: t.external_order_id, lineIds, deliveredAt: now.toISOString() })
  }
  return adapter.orderAction({
    action: input.action,
    externalOrderId: t.external_order_id,
    lineIds,
    reason,
    packet: input.packet,
    pickupSlotId: input.pickupSlotId,
    status: t.status,
    packetId: t.packet_id,
    trackingNumber: t.tracking_number,
    raw: t.raw,
    lineTaxRates: t.line_tax_rates ?? undefined,
  })
}

/** Keeps the tracking a failed marketplace confirmation was sent with, and why it failed. */
async function recordConfirmError(t: ActionTarget, input: ActionInput, message: string): Promise<void> {
  const trk = input.tracking
  if (!trk) return
  const err = message.slice(0, 500)
  const upd = await query(
    `UPDATE marketplace_shipments SET tracking_number = $2, courier = $3, tracking_url = COALESCE($4, tracking_url), confirm_error = $5, updated_at = now()
      WHERE id = (SELECT id FROM marketplace_shipments WHERE marketplace_order_id = $1 ORDER BY created_at DESC LIMIT 1)`,
    [t.id, trk.trackingNumber, trk.courier, trk.trackingUrl ?? null, err]
  )
  if (!upd.rowCount) {
    await query(
      `INSERT INTO marketplace_shipments (marketplace_order_id, order_id, channel, tracking_number, courier, tracking_url, confirm_error) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [t.id, t.order_id, t.channel, trk.trackingNumber, trk.courier, trk.trackingUrl ?? null, err]
    )
  }
}

/** Sends the action to the marketplace (or, with `manual` or a file-only channel, only records it), then records its result as an order event. */
export async function runOrderAction(adapter: MarketplaceAdapter, t: ActionTarget, input: ActionInput & { action: QueueAction }, now = new Date()): Promise<ActionResult> {
  const reason = input.reason?.trim() || undefined
  const trk = input.tracking
  const manual = !!input.manual || !!adapter.fileOnly
  let res: OrderActionResult
  if (manual) {
    const message = adapter.fileOnly ? `Recorded here only. Do the same on ${CHANNEL_LABEL[t.channel]} Seller Central.` : 'Recorded without calling the marketplace.'
    res = { ok: true, status: STATUS_AFTER[input.action], message }
  } else {
    try {
      res = await callAdapter(adapter, t, input, reason, now)
    } catch (e) {
      if (input.action === 'ship') await recordConfirmError(t, input, e instanceof Error ? e.message : String(e)).catch(() => null)
      throw e
    }
    if (!res.ok) {
      const message = res.message || `${CHANNEL_LABEL[t.channel]} did not accept the change.`
      if (input.action === 'ship') await recordConfirmError(t, input, message).catch(() => null)
      throw new Error(message)
    }
  }
  let shipment: ShipmentInfo | null = hasShipment(res.shipment) ? { ...res.shipment } : null
  if (input.action === 'ship' && trk) {
    shipment = {
      ...(shipment ?? {}),
      trackingNumber: trk.trackingNumber.trim(),
      courier: trk.courier.trim(),
      trackingUrl: trk.trackingUrl?.trim() || null,
      dispatchedAt: trk.shipDate ?? now.toISOString(),
      shipConfirmedAt: manual ? null : now.toISOString(),
      lineIds: t.line_ids,
    }
  } else if (input.action === 'mark_delivered' && (t.packet_id || t.tracking_number)) {
    shipment = { ...(shipment ?? {}), packetId: t.packet_id, trackingNumber: t.tracking_number, deliveredAt: now.toISOString() }
  }
  const outcome = await upsertMarketplaceOrder({
    channel: t.channel,
    externalOrderId: t.external_order_id,
    status: res.status ?? STATUS_AFTER[input.action],
    rawStatus: `${manual ? 'manual' : 'admin'}:${input.action}`,
    eventAt: input.action === 'ship' && trk?.shipDate ? trk.shipDate : now.toISOString(),
    currency: t.currency,
    shipment,
    lines: [],
    raw: t.raw ?? {},
  })
  if (availabilityMoved(outcome)) pushStockAfterOrderEvent()
  if (input.action === 'reject' && outcome.orderId) {
    await query(`UPDATE orders SET admin_notes = concat_ws(E'\\n', NULLIF(admin_notes, ''), $2::text), updated_at = now() WHERE id = $1`, [
      outcome.orderId,
      `Rejected on ${CHANNEL_LABEL[t.channel]}: ${reason}`.slice(0, 500),
    ])
  }
  return { ...outcome, shipment, message: res.message }
}
