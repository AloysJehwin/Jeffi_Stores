import 'server-only'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { loadRoutingSettings } from './routing-settings'
import { pickWarehouse } from './routing-pure'
import { OPEN_ORDER_SQL, type RoutingCandidate, type RoutingLine, type RoutingResult } from './types'

export { pickWarehouse, holdsLine, pincodeCloseness } from './routing-pure'

// Order routing: which warehouse should ship an order. The suggestion is stored on the order;
// assignment is automatic (when switched on) or by hand.

const SHIP_PIN = `COALESCE(NULLIF(btrim(o.shipping_address_snapshot->>'postal_code'), ''), NULLIF(btrim(o.shipping_address_snapshot->>'pincode'), ''), (SELECT a.postal_code FROM addresses a WHERE a.id = o.shipping_address_id))`

async function loadCandidates(): Promise<RoutingCandidate[]> {
  const whs = await queryMany<{ id: string; is_default: boolean; pincode: string | null }>(
    `SELECT id, is_default, pincode FROM warehouses WHERE is_active`
  )
  const holds = await queryMany<{ warehouse_id: string; product_id: string; variant_id: string | null; sub_variant_id: string | null; stock_quantity: number | null }>(
    `SELECT pw.warehouse_id, pw.product_id, pw.variant_id, pw.sub_variant_id, pw.stock_quantity
       FROM product_warehouses pw JOIN warehouses w ON w.id = pw.warehouse_id WHERE w.is_active`
  )
  return whs.map(w => ({
    id: w.id,
    isDefault: w.is_default,
    pincode: w.pincode,
    holds: holds
      .filter(h => h.warehouse_id === w.id)
      .map(h => ({ productId: h.product_id, variantId: h.variant_id, subVariantId: h.sub_variant_id, stock: h.stock_quantity })),
  }))
}

async function loadLines(orderId: string): Promise<RoutingLine[]> {
  const rows = await queryMany<{ id: string; product_id: string; variant_id: string | null; sub_variant_id: string | null; quantity: string }>(
    `SELECT id, product_id, variant_id, sub_variant_id, quantity FROM order_items
      WHERE order_id = $1 AND is_digital IS NOT TRUE AND product_id IS NOT NULL ORDER BY created_at, id`,
    [orderId]
  )
  return rows.map(r => ({
    orderItemId: r.id,
    productId: r.product_id,
    variantId: r.variant_id,
    subVariantId: r.sub_variant_id,
    quantity: Number(r.quantity) || 0,
  }))
}

export async function suggestWarehouse(orderId: string, preloaded?: { candidates: RoutingCandidate[] }): Promise<RoutingResult> {
  const [settings, lines, candidates, pin] = await Promise.all([
    loadRoutingSettings(),
    loadLines(orderId),
    preloaded?.candidates ?? loadCandidates(),
    queryOne<{ pin: string | null }>(`SELECT ${SHIP_PIN} AS pin FROM orders o WHERE o.id = $1`, [orderId]),
  ])
  return pickWarehouse(lines, candidates, pin?.pin ?? null, settings)
}

/** Writes suggested_warehouse_id / suggested_warehouse_lines / routable_lines for one order. */
export async function recomputeSuggestion(orderId: string, preloaded?: { candidates: RoutingCandidate[] }): Promise<RoutingResult> {
  const r = await suggestWarehouse(orderId, preloaded)
  await query(
    `UPDATE orders SET suggested_warehouse_id = $2, suggested_warehouse_lines = $3, routable_lines = $4 WHERE id = $1`,
    [orderId, r.warehouseId, r.lines, r.total]
  )
  return r
}

async function writeAssignment(orderIds: string[], warehouseId: string, by: 'auto' | 'manual'): Promise<number> {
  const r = await query(
    `UPDATE orders SET warehouse_id = $2, warehouse_assigned_by = $3, warehouse_assigned_at = NOW()
      WHERE id = ANY($1::uuid[]) AND awb_number IS NULL AND status NOT IN ('shipped','delivered','cancelled')
        AND warehouse_id IS DISTINCT FROM $2`,
    [orderIds, warehouseId, by]
  )
  if (r.rowCount) await query(`UPDATE order_items SET warehouse_id = NULL WHERE order_id = ANY($1::uuid[]) AND warehouse_id = $2`, [orderIds, warehouseId])
  return r.rowCount ?? 0
}

/** Recomputes the suggestion and, when auto-assign is on and the order has no warehouse, assigns it. Never throws. */
export async function autoAssignOnPlacement(orderId: string): Promise<void> {
  try {
    const [settings, cur] = await Promise.all([
      loadRoutingSettings(),
      queryOne<{ warehouse_id: string | null }>(`SELECT warehouse_id FROM orders WHERE id = $1`, [orderId]),
    ])
    const r = await recomputeSuggestion(orderId)
    if (settings.autoAssign && cur && !cur.warehouse_id && r.warehouseId) await writeAssignment([orderId], r.warehouseId, 'auto')
  } catch (err) {
    console.error('[warehouse routing]', orderId, (err as Error)?.message)
  }
}

export interface AssignCounts {
  assigned: number
  skipped: number
}

export async function assignWarehouse(orderIds: string[], warehouseId: string): Promise<AssignCounts> {
  const wh = await queryOne<{ id: string }>(`SELECT id FROM warehouses WHERE id = $1 AND is_active`, [warehouseId])
  if (!wh) throw new Error('Warehouse not found or inactive')
  const assigned = await writeAssignment(orderIds, warehouseId, 'manual')
  return { assigned, skipped: orderIds.length - assigned }
}

export async function assignSuggested(orderIds: string[]): Promise<AssignCounts> {
  const rows = await queryMany<{ id: string; suggested_warehouse_id: string | null }>(
    `SELECT id, suggested_warehouse_id FROM orders WHERE id = ANY($1::uuid[])`,
    [orderIds]
  )
  const byWh = new Map<string, string[]>()
  for (const r of rows) if (r.suggested_warehouse_id) byWh.set(r.suggested_warehouse_id, [...(byWh.get(r.suggested_warehouse_id) ?? []), r.id])
  let assigned = 0
  for (const [wh, ids] of byWh) assigned += await writeAssignment(ids, wh, 'manual')
  return { assigned, skipped: orderIds.length - assigned }
}

export type SplitResult = { ok: true; moved: number } | { ok: false; error: string }

/** Each line goes to the warehouse that holds it when that is not the order's own. */
export async function splitShipment(orderId: string): Promise<SplitResult> {
  const settings = await loadRoutingSettings()
  if (!settings.allowSplit) return { ok: false, error: 'Split shipments are switched off in the routing settings' }
  const o = await queryOne<{ warehouse_id: string | null; awb_number: string | null }>(`SELECT warehouse_id, awb_number FROM orders WHERE id = $1`, [orderId])
  if (!o) return { ok: false, error: 'Order not found' }
  if (!o.warehouse_id) return { ok: false, error: 'Assign a warehouse to the order first' }
  if (o.awb_number) return { ok: false, error: 'The order already has a shipment' }
  const r = await suggestWarehouse(orderId)
  let moved = 0
  for (const item of r.perItem) {
    if (!item.warehouseIds.length || item.warehouseIds.includes(o.warehouse_id)) continue
    const dest = item.warehouseIds.find(id => r.perWarehouse.some(p => p.warehouseId === id)) ?? item.warehouseIds[0]
    const u = await query(`UPDATE order_items SET warehouse_id = $2 WHERE id = $1 AND warehouse_id IS DISTINCT FROM $2`, [item.orderItemId, dest])
    moved += u.rowCount ?? 0
  }
  return { ok: true, moved }
}

export async function unsplit(orderId: string): Promise<number> {
  const r = await query(`UPDATE order_items SET warehouse_id = NULL WHERE order_id = $1 AND warehouse_id IS NOT NULL`, [orderId])
  return r.rowCount ?? 0
}

/** Refreshes suggestions on unshipped orders after warehouses or assignments change. */
export async function recomputeOpenOrders(limit = 500): Promise<number> {
  const ids = await queryMany<{ id: string }>(
    `SELECT o.id FROM orders o WHERE ${OPEN_ORDER_SQL} ORDER BY o.created_at DESC LIMIT $1`,
    [limit]
  )
  const candidates = await loadCandidates()
  let n = 0
  for (const { id } of ids) {
    try {
      await recomputeSuggestion(id, { candidates })
      n++
    } catch {}
  }
  return n
}

export interface MismatchRow {
  id: string
  order_number: string
  assigned_code: string | null
  suggested_code: string
  suggested_warehouse_lines: number | null
  routable_lines: number | null
}

/** Open orders whose suggestion differs from (or has no) assignment. */
export async function listMismatches(limit = 50): Promise<MismatchRow[]> {
  return queryMany<MismatchRow>(
    `SELECT o.id, o.order_number, a.code AS assigned_code, s.code AS suggested_code, o.suggested_warehouse_lines, o.routable_lines
       FROM orders o JOIN warehouses s ON s.id = o.suggested_warehouse_id LEFT JOIN warehouses a ON a.id = o.warehouse_id
      WHERE ${OPEN_ORDER_SQL} AND o.suggested_warehouse_id IS DISTINCT FROM o.warehouse_id
      ORDER BY o.created_at DESC LIMIT $1`,
    [limit]
  )
}
