import type { PoolClient } from 'pg'
import { logStockMovement, recomputeStockStatusForProduct } from '@/lib/orders/inventory'
import { restoreNonPerishableShelfStock } from '@/lib/catalog/shelf'
import { decideTransition, type Transition } from './order-state'
import { rollupStatus } from './mapping'
import { STATUS_RANK, isMarketStatus, type MarketStatus, type NormalizedLine, type NormalizedOrder } from './types'

// Events about some of an order's lines (one packet of several, one cancelled item): the order moves
// to the least advanced live line, only the named units change, and cancelled units give back their
// stock and value. A line cancelled after it shipped is a return of that line.

export interface KnownUnit {
  external_line_id: string
  unit_index: number
  sku: string | null
  status: string | null
  product_id: string | null
  variant_id: string | null
  sub_variant_id: string | null
}

const GONE: MarketStatus[] = ['cancelled', 'rejected', 'returned']
export const isCancelled = (s?: string | null) => s === 'cancelled' || s === 'rejected'
export const isLive = (s?: string | null) => !GONE.includes(s as MarketStatus)
const rank = (s?: string | null) => (isMarketStatus(s) ? STATUS_RANK[s] : 0)

export async function loadUnits(db: PoolClient, marketplaceOrderId: string): Promise<KnownUnit[]> {
  const r = await db.query<KnownUnit>(
    `SELECT external_line_id, unit_index, sku, status, product_id, variant_id, sub_variant_id
       FROM marketplace_order_items WHERE marketplace_order_id = $1 ORDER BY external_line_id, unit_index`,
    [marketplaceOrderId]
  )
  return r?.rows ?? []
}

export interface EventPlan {
  transition: Transition
  partial: boolean
  /** The event's lines with the status each should take. */
  lines: NormalizedLine[]
  /** Live units this event cancels while the order itself stays live. */
  cancelled: KnownUnit[]
  /** Lines this event returns while the order itself stays live. */
  returnedLineIds: string[]
}

export function planEvent(
  prior: { status: MarketStatus; eventAt?: string | null } | null,
  units: KnownUnit[],
  o: Pick<NormalizedOrder, 'status' | 'eventAt' | 'lines'>
): EventPlan {
  const whole = (): EventPlan => ({ transition: decideTransition(prior, { status: o.status, eventAt: o.eventAt }), partial: false, lines: o.lines, cancelled: [], returnedLineIds: [] })
  if (!prior || !units.length || !o.lines.length || !isLive(prior.status)) return whole()

  // The order's status is a floor for its live lines: rows written before an order-only event may lag.
  const known = units.map(u => (isLive(u.status) && rank(u.status) < rank(prior.status) ? { ...u, status: prior.status } : u))
  const before = new Map<string, string | null>()
  for (const u of known) if (!before.has(u.external_line_id) || isLive(u.status)) before.set(u.external_line_id, u.status)
  // Unknown line ids mean the event identifies lines differently: treat it as about the whole order.
  if (o.lines.some(l => !before.has(l.lineId))) return whole()

  const named = new Set(o.lines.map(l => l.lineId))
  const others = known.filter(u => !named.has(u.external_line_id) && isLive(u.status))
  const partial = others.length > 0
  const mixed = o.lines.some(l => l.status && !isLive(l.status) && isLive(o.status))
  if (!partial && !mixed) return whole()

  const lines: NormalizedLine[] = []
  for (const l of o.lines) {
    const was = before.get(l.lineId)
    let next: MarketStatus = l.status ?? o.status
    if (isCancelled(next) && isLive(was) && rank(was) >= STATUS_RANK.shipped) next = 'returned'
    if (isMarketStatus(was) && rank(next) < rank(was)) continue
    lines.push({ ...l, status: next })
  }

  let transition: Transition
  if (partial) {
    const rolled = rollupStatus([...others.map(u => (isMarketStatus(u.status) ? u.status : prior.status)), ...lines.map(l => l.status)]) ?? prior.status
    const status = rank(rolled) > rank(prior.status) ? rolled : prior.status
    transition = { apply: lines.length > 0, status, changed: status !== prior.status }
  } else {
    transition = decideTransition(prior, { status: o.status, eventAt: o.eventAt })
  }
  if (!transition.apply || !isLive(transition.status)) return { transition, partial, lines, cancelled: [], returnedLineIds: [] }

  const nextByLine = new Map(lines.map(l => [l.lineId, l.status]))
  // Only the units the event's quantity covers are marked, so only those are released.
  const quantity = new Map(lines.map(l => [l.lineId, l.quantity]))
  const cancelled = known.filter(u => isLive(u.status) && isCancelled(nextByLine.get(u.external_line_id)) && u.unit_index <= (quantity.get(u.external_line_id) ?? 0))
  const returnedLineIds = lines.filter(l => l.status === 'returned' && isLive(before.get(l.lineId))).map(l => l.lineId)
  return { transition, partial, lines, cancelled, returnedLineIds }
}

/** Takes cancelled units off our order: stock comes back if it was deducted (plain products), and the
 * order's lines shrink so a later deduct or restore covers only what is still live. */
export async function releaseCancelledUnits(
  db: PoolClient,
  input: { orderId: string; units: KnownUnit[]; deducted: boolean }
): Promise<{ restored: number; notes: string[] }> {
  const groups = new Map<string, { unit: KnownUnit; count: number }>()
  for (const u of input.units) {
    if (!u.product_id) continue
    const key = [u.product_id, u.variant_id, u.sub_variant_id, u.sku].join('|')
    const g = groups.get(key)
    if (g) g.count++
    else groups.set(key, { unit: u, count: 1 })
  }
  let restored = 0
  const notes: string[] = []
  for (const { unit, count } of groups.values()) {
    // The same SKU can sit on several order lines: take from each until the count is used up.
    const items = (
      await db.query<{ id: string; quantity: string; perishable: boolean | null; serialized: boolean | null }>(
        `SELECT oi.id, oi.quantity, p.perishable, p.serialized FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
          WHERE oi.order_id = $1 AND oi.product_id = $2 AND oi.variant_id IS NOT DISTINCT FROM $3::uuid
            AND oi.sub_variant_id IS NOT DISTINCT FROM $4::uuid AND oi.product_sku IS NOT DISTINCT FROM $5
          ORDER BY oi.id FOR UPDATE OF oi`,
        [input.orderId, unit.product_id, unit.variant_id, unit.sub_variant_id, unit.sku]
      )
    ).rows
    let left = count
    let held = 0
    for (const item of items) {
      const qty = Number(item.quantity) || 0
      const n = Math.min(left, qty)
      if (n <= 0) continue
      left -= n
      if (input.deducted) {
        // Batch and serial stock can't be split by line safely; the row stays so a full cancel restores it.
        if (item.perishable || item.serialized) {
          held += n
          continue
        }
        const [table, id] = unit.sub_variant_id ? ['product_sub_variants', unit.sub_variant_id] : unit.variant_id ? ['product_variants', unit.variant_id] : ['products', unit.product_id!]
        const before = Number((await db.query<{ inventory_quantity: string }>(`SELECT inventory_quantity FROM ${table} WHERE id = $1 FOR UPDATE`, [id])).rows[0]?.inventory_quantity ?? 0) || 0
        await db.query(`UPDATE ${table} SET inventory_quantity = inventory_quantity + $1 WHERE id = $2`, [n, id])
        // Its own reference type: restoreOrderStock must still restore the remaining lines later.
        await logStockMovement(db, {
          productId: unit.product_id!,
          variantId: unit.variant_id,
          subVariantId: unit.sub_variant_id,
          transactionType: 'return',
          quantityChange: n,
          referenceType: 'order_line',
          referenceId: input.orderId,
          currentStock: before,
          notes: 'Marketplace cancelled this line',
        })
        await restoreNonPerishableShelfStock(db, unit.product_id!, unit.variant_id, unit.sub_variant_id, n, null, input.orderId)
        await recomputeStockStatusForProduct(db, unit.product_id!)
        restored += n
      }
      if (qty - n <= 0) await db.query(`DELETE FROM order_items WHERE id = $1`, [item.id])
      else
        await db.query(
          `UPDATE order_items SET quantity = $2::numeric, tax_amount = ROUND(COALESCE(tax_amount, 0) * $2::numeric / NULLIF(quantity, 0), 2),
             taxable_amount = ROUND(taxable_amount * $2::numeric / NULLIF(quantity, 0), 2), cgst_amount = ROUND(cgst_amount * $2::numeric / NULLIF(quantity, 0), 2),
             sgst_amount = ROUND(sgst_amount * $2::numeric / NULLIF(quantity, 0), 2), igst_amount = ROUND(igst_amount * $2::numeric / NULLIF(quantity, 0), 2),
             total_price = ROUND(unit_price * $2::numeric, 2) WHERE id = $1`,
          [item.id, qty - n]
        )
    }
    if (held) notes.push(`${held} cancelled unit(s) of ${unit.sku} are batch or serial tracked: add them back to stock on the product.`)
  }
  return { restored, notes }
}

/** Value and tax of the units still live, for an order that lost some of its lines. A unit stored without
 * tax (before it was kept) gets it from the product's rate: marketplace prices include GST. */
export async function liveTotals(db: PoolClient, marketplaceOrderId: string, gstOn: boolean): Promise<{ total: number; tax: number }> {
  const r = await db.query<{ total: string; tax: string }>(
    `SELECT COALESCE(SUM(i.unit_price), 0) AS total,
            COALESCE(SUM(COALESCE(i.unit_tax, CASE WHEN $2::boolean AND p.gst_percentage > 0 THEN ROUND(i.unit_price - i.unit_price / (1 + p.gst_percentage / 100.0), 2) END)), 0) AS tax
       FROM marketplace_order_items i LEFT JOIN products p ON p.id = i.product_id
      WHERE i.marketplace_order_id = $1 AND COALESCE(i.status, '') NOT IN ('cancelled', 'rejected')`,
    [marketplaceOrderId, gstOn]
  )
  return { total: Number(r?.rows?.[0]?.total ?? 0) || 0, tax: Number(r?.rows?.[0]?.tax ?? 0) || 0 }
}
