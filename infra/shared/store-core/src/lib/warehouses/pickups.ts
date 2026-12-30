import 'server-only'
import { orderAddressJoinSql } from '@jeffi/gst'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { walletBlocksShipment, chargeDeliveryEstimate } from '@/lib/payments/wallet'
import { EXCLUDE_STATUSES } from '@/lib/shipping/delhivery-pickups'
import { pickupLocationFor, providerAwbStatuses, schedulePickupAtProvider } from './provider-sync'
import type { ProviderId } from './types'

// Pickup requests per warehouse. Provider calls go through provider-sync.

const PROVIDER: ProviderId = 'delhivery'
const PICKED_UP = new Set(['PU', 'IT', 'RAD', 'OT', 'OD', 'DL', 'RTO', 'RTRN', 'RTO-IT', 'RTO-OT', 'RTO-OFD', 'RTO-DL'])
const SLOT = /^\d{2}:\d{2}$/

export type PickupResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; status: number; details?: string }
const fail = (error: string, status = 400, details?: string): { ok: false; error: string; status: number; details?: string } => ({ ok: false, error, status, details })

export interface PickupOrder {
  id: string
  order_number: string
  awb_number: string
  status: string
  created_at: string
  customer_name: string | null
  city: string | null
  state: string | null
  postal_code: string | null
}

export interface PickupRow {
  id: string
  pickup_id: string | null
  pickup_date: string
  awb_count: number
  awbs: string[]
  pickup_status: string
  pickup_slot: string | null
  package_count: number | null
  cancelled_at: string | null
  warehouse_id: string | null
  created_at: string
}

const notInPickup = `NOT EXISTS (SELECT 1 FROM delhivery_pickup_requests r WHERE r.cancelled_at IS NULL AND r.pickup_status IN ('pending','picked_up') AND o.awb_number = ANY(r.awbs))`

/** Orders with an AWB for this warehouse (or unassigned ones when it is the default) not yet in a live pickup. */
export async function eligibleOrders(warehouseId: string, ids?: string[]): Promise<PickupOrder[]> {
  const wh = await queryOne<{ is_default: boolean }>(`SELECT is_default FROM warehouses WHERE id = $1`, [warehouseId])
  if (!wh) return []
  const params: unknown[] = [warehouseId, wh.is_default, [...EXCLUDE_STATUSES]]
  let idFilter = ''
  if (ids) {
    params.push(ids)
    idFilter = `AND o.id = ANY($4::uuid[])`
  }
  return queryMany<PickupOrder>(
    `SELECT o.id, o.order_number, o.awb_number, o.status, o.created_at, o.customer_name, sa.city, sa.state, sa.postal_code
       FROM orders o ${orderAddressJoinSql('sa', 'o')}
      WHERE o.awb_number IS NOT NULL AND o.shipping_provider IS DISTINCT FROM 'manual' AND o.payment_status = 'paid' AND o.status <> ALL($3::text[])
        AND (o.warehouse_id = $1 OR ($2 AND o.warehouse_id IS NULL)) AND ${notInPickup} ${idFilter}
      ORDER BY o.created_at DESC LIMIT 200`,
    params
  )
}

export async function listPickups(warehouseId?: string | null, limit = 50): Promise<PickupRow[]> {
  return queryMany<PickupRow>(
    `SELECT r.id, r.pickup_id, r.pickup_date::text AS pickup_date, r.awb_count, r.awbs, r.pickup_status, r.pickup_slot, r.package_count,
            r.cancelled_at, r.warehouse_id, r.created_at
       FROM delhivery_pickup_requests r
      WHERE ($1::uuid IS NULL OR r.warehouse_id = $1 OR (r.warehouse_id IS NULL AND EXISTS (SELECT 1 FROM warehouses w WHERE w.id = $1 AND w.is_default)))
      ORDER BY r.created_at DESC LIMIT $2`,
    [warehouseId ?? null, limit]
  )
}

export async function requestPickup(p: {
  warehouseId: string
  orderIds: string[]
  pickupDate: string
  slot?: string | null
  packageCount?: number | null
}): Promise<PickupResult<{ pickupId: string | null; orderCount: number; awbs: string[] }>> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.pickupDate)) return fail('Invalid pickup date')
  if (p.slot && !SLOT.test(p.slot)) return fail('Invalid time slot')
  if (!p.orderIds.length) return fail('No orders selected')
  const eligible = await eligibleOrders(p.warehouseId, p.orderIds)
  if (!eligible.length) return fail('No eligible orders found (must have AWB, be paid, not yet shipped or cancelled)', 422)
  const location = await pickupLocationFor(p.warehouseId, PROVIDER)
  if (!location) return fail('This warehouse is not registered with the delivery provider yet. Re-sync it first.', 422)

  const tenantId = await billingTenantId()
  if (await walletBlocksShipment(tenantId).catch(() => true))
    return fail('Wallet balance is below the minimum. Recharge the wallet before requesting pickups.', 402)
  const held = await chargeDeliveryEstimate({
    tenantId,
    items: await estimates(eligible.map(o => o.id)),
  })
  if (!held.ok) return fail(held.error ?? 'Wallet charge failed', 402)

  const awbs = eligible.map(o => o.awb_number)
  const count = Math.max(awbs.length, p.packageCount ?? 0)
  const r = await schedulePickupAtProvider(PROVIDER, { location, date: p.pickupDate, time: p.slot ? `${p.slot}:00` : undefined, packageCount: count })
  if (!r.ok) return fail('The provider rejected the pickup request', 422, r.error)
  await query(
    `INSERT INTO delhivery_pickup_requests (pickup_id, pickup_date, awb_count, awbs, raw_response, pickup_status, warehouse_id, pickup_slot, package_count)
     VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8)`,
    [r.pickupId ?? null, p.pickupDate, awbs.length, awbs, JSON.stringify(r.raw ?? {}), p.warehouseId, p.slot ?? null, count]
  )
  await query(
    `UPDATE orders SET status = 'processing', updated_at = NOW() WHERE id = ANY($1::uuid[]) AND status NOT IN ('processing','shipped','delivered')`,
    [eligible.map(o => o.id)]
  )
  return { ok: true, pickupId: r.pickupId ?? null, orderCount: eligible.length, awbs }
}

async function estimates(orderIds: string[]) {
  const rows = await queryMany<{ awb_number: string; order_number: string; shipping_amount: string | null }>(
    `SELECT awb_number, order_number, shipping_amount FROM orders WHERE id = ANY($1::uuid[])`,
    [orderIds]
  )
  return rows.map(o => ({ awb: o.awb_number, orderRef: o.order_number, estimateInr: Number(o.shipping_amount) || 0 }))
}

/** A new provider request for the same AWBs; the old row is kept as 'rescheduled'. */
export async function reschedulePickup(id: string, p: { date: string; slot?: string | null }): Promise<PickupResult<{ pickupId: string | null }>> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) return fail('Invalid pickup date')
  if (p.slot && !SLOT.test(p.slot)) return fail('Invalid time slot')
  const old = await queryOne<PickupRow>(`SELECT * FROM delhivery_pickup_requests WHERE id = $1`, [id])
  if (!old) return fail('Pickup not found', 404)
  if (old.cancelled_at || old.pickup_status !== 'pending') return fail('Only a pending pickup can be rescheduled', 409)
  const location = await pickupLocationFor(old.warehouse_id, PROVIDER)
  if (!location) return fail('This warehouse is not registered with the delivery provider', 422)
  const r = await schedulePickupAtProvider(PROVIDER, {
    location,
    date: p.date,
    time: p.slot ? `${p.slot}:00` : undefined,
    packageCount: old.package_count ?? old.awb_count,
  })
  if (!r.ok) return fail('The provider rejected the pickup request', 422, r.error)
  await query(`UPDATE delhivery_pickup_requests SET cancelled_at = NOW(), pickup_status = 'rescheduled' WHERE id = $1`, [id])
  await query(
    `INSERT INTO delhivery_pickup_requests (pickup_id, pickup_date, awb_count, awbs, raw_response, pickup_status, warehouse_id, pickup_slot, package_count)
     VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8)`,
    [r.pickupId ?? null, p.date, old.awb_count, old.awbs, JSON.stringify(r.raw ?? {}), old.warehouse_id, p.slot ?? old.pickup_slot, old.package_count]
  )
  return { ok: true, pickupId: r.pickupId ?? null }
}

/** Local cancel only: the provider has no cancel API, so an already registered request may still be attempted. */
export async function cancelPickup(id: string): Promise<PickupResult> {
  const r = await query(
    `UPDATE delhivery_pickup_requests SET cancelled_at = NOW(), pickup_status = 'cancelled'
      WHERE id = $1 AND cancelled_at IS NULL AND pickup_status = 'pending'`,
    [id]
  )
  return r.rowCount ? { ok: true } : fail('Only a pending pickup can be cancelled', 409)
}

/** Marks pending pickups picked up when the provider shows their AWBs moving. */
export async function pollPickupStatuses(): Promise<{ checked: number; updated: number }> {
  const pending = await queryMany<{ id: string; awbs: string[] }>(
    `SELECT id, awbs FROM delhivery_pickup_requests
      WHERE pickup_status = 'pending' AND cancelled_at IS NULL AND created_at > NOW() - INTERVAL '14 days' ORDER BY created_at DESC LIMIT 50`
  )
  const all = [...new Set(pending.flatMap(r => r.awbs ?? []))]
  const statuses: Record<string, string> = {}
  for (let i = 0; i < all.length; i += 50) Object.assign(statuses, (await providerAwbStatuses(PROVIDER, all.slice(i, i + 50))) ?? {})
  let updated = 0
  for (const r of pending) {
    if ((r.awbs ?? []).some(a => PICKED_UP.has(statuses[a] ?? ''))) {
      await query(`UPDATE delhivery_pickup_requests SET pickup_status = 'picked_up' WHERE id = $1`, [r.id])
      updated++
    }
  }
  return { checked: pending.length, updated }
}
