import type { PoolClient } from 'pg'
import { getFeatureFlags } from './site-controls'
import { logStockMovement, recomputeStockStatusForProduct } from './inventory'
import { restoreNonPerishableShelfStock, syncPerishableStock } from './shelf'
import { deductStockForLines, InsufficientStockError, resolveLineUnit } from './inventory-deduct'
import { restoreTrackedLine, SERIAL_GRAIN_IS_LEAF } from './order-stock'

// The lines of an order whose goods already left the stock change (an invoice corrected, items adjusted after an override):
// the difference is booked in pieces per product, option and sub-option, in the transaction that changes the lines. Fewer
// go back to the batch or serial they came from, more go out as the sale takes them. The rows keep the order as reference
// (its invoice number) and carry the note CORRECTION. Kept in step with infra/shared/store-core/src/lib/orders/stock-correction.ts.

/** Ledger note of a correction; the stock pages show it in the reader's words. */
export const CORRECTION = 'correction'

export interface HeldGrain {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  product_name: string
  variant_name: string | null
  warehouse_id: string | null
  pieces: number
}

/** Pieces per product / option / sub-option; null when the order's goods were never taken, or went back with it. */
export type HeldPieces = Map<string, HeldGrain> | null

const EPS = 1e-6
const grainKey = (r: { product_id: string; variant_id?: string | null; sub_variant_id?: string | null }) =>
  `${r.product_id}:${r.variant_id || ''}:${r.sub_variant_id || ''}`
const round3 = (n: number) => Math.round(n * 1000) / 1000
const NO_LINE = '00000000-0000-0000-0000-000000000000'

/** What the order's physical lines hold, counted as its sale counted them. Take it before the lines change. */
export async function piecesOnLines(client: PoolClient, orderId: string): Promise<HeldPieces> {
  const order = (
    await client.query(
      `SELECT o.source, o.warehouse_id FROM orders o
        WHERE o.id = $1 AND o.status NOT IN ('cancelled', 'returned')
          AND EXISTS (SELECT 1 FROM inventory_transactions it
                       WHERE it.reference_type = 'order' AND it.reference_id = o.id AND it.transaction_type = 'sale')`,
      [orderId]
    )
  ).rows[0]
  if (!order) return null
  const lines = await client.query(
    `SELECT product_id, variant_id, sub_variant_id, product_name, variant_name, quantity, buy_unit, sold_unit,
            sold_unit_factor, base_quantity, warehouse_id
       FROM order_items WHERE order_id = $1 AND is_digital = FALSE AND product_id IS NOT NULL`,
    [orderId]
  )
  const held = new Map<string, HeldGrain>()
  for (const r of lines.rows) {
    const { baseQty } = await resolveLineUnit(client, r, { defaultUnitFallback: order.source !== 'online' })
    const g = held.get(grainKey(r))
    if (g) g.pieces += baseQty
    else
      held.set(grainKey(r), {
        product_id: r.product_id,
        variant_id: r.variant_id || null,
        sub_variant_id: r.sub_variant_id || null,
        product_name: r.product_name,
        variant_name: r.variant_name ?? null,
        warehouse_id: r.warehouse_id ?? order.warehouse_id ?? null,
        pieces: baseQty,
      })
  }
  return held
}

interface Move {
  grain: HeldGrain
  pieces: number
  serialized: boolean
  tracked: boolean
}

// Per grain: never more back than the ledger still has out, never more out than the lines now hold. Pieces that already
// came back (a return) are not put back again by a correction that follows them.
async function planCorrection(client: PoolClient, orderId: string, before: Map<string, HeldGrain>, after: Map<string, HeldGrain>) {
  const out = new Map<string, number>()
  const ledger = await client.query(
    `SELECT product_id, variant_id, sub_variant_id, -SUM(quantity_change) AS out FROM inventory_transactions
      WHERE reference_type = 'order' AND reference_id = $1 AND transaction_type IN ('sale', 'return')
      GROUP BY product_id, variant_id, sub_variant_id`,
    [orderId]
  )
  for (const r of ledger.rows) out.set(grainKey(r), parseFloat(r.out) || 0)
  const more: Move[] = []
  const back: Move[] = []
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(key)?.pieces ?? 0
    const now = after.get(key)?.pieces ?? 0
    const held = out.get(key) ?? 0
    const grain = (after.get(key) ?? before.get(key))!
    const pieces = round3(now > was ? Math.min(now - was, now - held) : Math.min(was - now, held - now))
    if (!(pieces > EPS)) continue
    const flags = (await client.query(`SELECT perishable, serialized FROM products WHERE id = $1`, [grain.product_id])).rows[0]
    const move = { grain, pieces, serialized: !!flags?.serialized, tracked: !!flags?.perishable || !!flags?.serialized }
    ;(now > was ? more : back).push(move)
  }
  return { more, back }
}

async function giveBack(client: PoolClient, orderId: string, m: Move): Promise<void> {
  const { product_id: productId, variant_id: variantId, sub_variant_id: subVariantId } = m.grain
  if (m.tracked) {
    const serials: string[] = []
    await restoreTrackedLine(client, orderId, productId, variantId, subVariantId, [], m.pieces, serials)
    if (serials.length) {
      await client.query(
        `UPDATE product_serials ps SET status = 'in_stock', order_id = NULL, sold_at = NULL, updated_at = NOW()
          WHERE ps.order_id = $1 AND ps.status = 'sold' AND ps.serial_number = ANY($2::text[]) AND ${SERIAL_GRAIN_IS_LEAF}`,
        [orderId, serials]
      )
      await client.query(
        `UPDATE product_serials ps SET status = 'returned', returned_at = NOW(), updated_at = NOW()
          WHERE ps.order_id = $1 AND ps.status = 'sold' AND ps.serial_number = ANY($2::text[]) AND NOT (${SERIAL_GRAIN_IS_LEAF})`,
        [orderId, serials]
      )
    }
    await syncPerishableStock(client, productId, variantId, subVariantId)
  } else {
    const [table, id] = subVariantId
      ? ['product_sub_variants', subVariantId]
      : variantId
        ? ['product_variants', variantId]
        : ['products', productId]
    const row = await client.query(`SELECT inventory_quantity FROM ${table} WHERE id = $1 FOR UPDATE`, [id])
    const before = parseFloat(row.rows[0]?.inventory_quantity ?? '0') || 0
    await client.query(`UPDATE ${table} SET inventory_quantity = inventory_quantity + $1 WHERE id = $2`, [m.pieces, id])
    await logStockMovement(client, {
      productId,
      variantId,
      subVariantId,
      transactionType: 'return',
      quantityChange: m.pieces,
      referenceType: 'order',
      referenceId: orderId,
      currentStock: before,
    })
    await restoreNonPerishableShelfStock(client, productId, variantId, subVariantId, m.pieces, m.grain.warehouse_id, orderId)
  }
  await recomputeStockStatusForProduct(client, productId)
}

/**
 * Books what changed since `before` (piecesOnLines before the change). More pieces are refused, in the sale's own words,
 * when they are not in stock or when serial numbers would have to be picked; the caller's transaction then writes nothing.
 * Calling it again books nothing more.
 */
export async function bookStockCorrection(client: PoolClient, orderId: string, before: HeldPieces): Promise<void> {
  if (!before) return
  const after = (await piecesOnLines(client, orderId)) ?? new Map<string, HeldGrain>()
  const { more, back } = await planCorrection(client, orderId, before, after)
  if (!more.length && !back.length) return
  if (!(await getFeatureFlags()).inventoryValidationEnabled) return
  // Serial numbers refuse first: the sale asks for them to be picked, which a correction cannot do.
  more.sort((a, b) => Number(b.serialized) - Number(a.serialized))
  for (const m of more) {
    const g = m.grain
    // No line of its own: the sale's tags (a line's batch) stay as the sale set them.
    await deductStockForLines(
      client,
      orderId,
      [{ id: NO_LINE, product_id: g.product_id, variant_id: g.variant_id, sub_variant_id: g.sub_variant_id, product_name: g.product_name, variant_name: g.variant_name, quantity: m.pieces, base_quantity: m.pieces }],
      { requireSerialAssignments: true }
    )
  }
  for (const m of back) await giveBack(client, orderId, m)
  // Every row this transaction wrote for the order shares its timestamp.
  await client.query(
    `UPDATE inventory_transactions SET notes = $2
      WHERE reference_type = 'order' AND reference_id = $1 AND notes IS NULL AND created_at = NOW()`,
    [orderId, CORRECTION]
  )
}

/** A correction the stock refused, as a 409 answer for staff; null for any other error. */
export function stockCorrectionRefusal(err: unknown): { error: string; code?: string } | null {
  if (err instanceof InsufficientStockError) return { error: err.message, code: err.code }
  const message = err instanceof Error ? err.message : ''
  return /^Serial numbers for ".*" — expected \d+ serial number\(s\), got \d+$/.test(message) ? { error: message } : null
}
