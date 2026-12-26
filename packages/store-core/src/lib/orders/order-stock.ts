import type { PoolClient } from 'pg'
import { withTransaction } from '@/lib/shared/db'
import { logStockMovement, recomputeStockStatusForProduct } from '@/lib/orders/inventory'
import { restoreNonPerishableShelfStock, syncPerishableStock } from '@/lib/catalog/shelf'
import { unitScopeSql } from '@jeffi/api-contracts/src/selling-units'

// A line's bought unit ($1) within the set in force for its product / variant / sub-variant ($2-$4).
const LINE_UNIT_SQL = `SELECT pu.factor, pu.dimension FROM (SELECT 1) x
  LEFT JOIN product_units pu ON ${unitScopeSql('pu', '$2', '$3', '$4')} AND pu.unit = $1
  LIMIT 1`

/**
 * Restores inventory when an order is returned or cancelled. A return gives the lines that came back
 * (`only`): just those go back, at the quantity that came back; without them every line goes back.
 * - Tracked products (perishable / serialized): restores the batches the sale
 *   consumed; a batch that the sale emptied (and was therefore deleted) is
 *   recreated from the ledger snapshot so the units keep their lot and expiry
 * - Serials go back to in_stock only at a grain that still holds stock; at a
 *   retired grain they are marked returned instead
 * - Syncs shelf_stock for tracked products; puts plain ones back into one bin
 *
 * Safe to call multiple times: what earlier runs put back (inventory_transactions) is
 * never put back again, so a later return or a cancellation brings back only the rest.
 *
 * Returns a `skipped` list of grains whose variant/sub-variant no longer holds
 * stock (retired by a product edit after the order was placed). Those are NOT
 * restocked and the caller can surface a warning. Acceptance of the return itself
 * is the admin's call; this only reports.
 */
export interface RestoreSkip {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  reason: string
}

/** A line that came back and how much of it, in the units it was sold in. */
export interface ReturnedLine {
  orderItemId: string
  quantity: number
}

type Client = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> }

const GRAIN = `product_id = $1 AND variant_id IS NOT DISTINCT FROM $2::uuid AND sub_variant_id IS NOT DISTINCT FROM $3::uuid`
// Stock quantities can be fractions (weights): anything below this is nothing.
const EPS = 1e-6

// A serial can only return to stock at a grain that still holds stock: an active
// sub-variant, an active variant without sub-variants, or a product without variants.
export const SERIAL_GRAIN_IS_LEAF = `CASE
  WHEN ps.sub_variant_id IS NOT NULL THEN EXISTS (
    SELECT 1 FROM product_sub_variants sv JOIN product_variants v ON v.id = sv.variant_id
     WHERE sv.id = ps.sub_variant_id AND sv.is_active = true AND v.is_active = true)
  WHEN ps.variant_id IS NOT NULL THEN EXISTS (
    SELECT 1 FROM product_variants v WHERE v.id = ps.variant_id AND v.is_active = true
       AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = v.id AND sv.is_active = true))
  ELSE NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = ps.product_id AND v.is_active = true)
END`

async function grainIsLeaf(
  client: Client,
  productId: string,
  variantId: string | null,
  subVariantId: string | null
): Promise<boolean> {
  const r = await client.query(
    `SELECT CASE
       WHEN $3::uuid IS NOT NULL THEN EXISTS (
         SELECT 1 FROM product_sub_variants sv JOIN product_variants v ON v.id = sv.variant_id
          WHERE sv.id = $3 AND sv.is_active = true AND v.is_active = true)
       WHEN $2::uuid IS NOT NULL THEN EXISTS (
         SELECT 1 FROM product_variants v WHERE v.id = $2 AND v.is_active = true
            AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = v.id AND sv.is_active = true))
       ELSE NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = $1 AND v.is_active = true)
     END AS is_leaf`,
    [productId, variantId, subVariantId]
  )
  return r.rows[0]?.is_leaf !== false
}

// Where a recreated batch goes: the grain's latest batch or shelf location, else the
// first active open shelf. Null only when no warehouse exists at all.
async function fallbackLocation(
  client: Client,
  productId: string,
  variantId: string | null,
  subVariantId: string | null
): Promise<string | null> {
  const r = await client.query(
    `SELECT location_id FROM (
       SELECT location_id, 1 AS pri, updated_at AS ts FROM product_batches WHERE ${GRAIN} AND location_id IS NOT NULL
       UNION ALL
       SELECT location_id, 2, updated_at FROM shelf_stock WHERE ${GRAIN}
       UNION ALL
       SELECT sl.id, 3, sl.created_at FROM shelf_locations sl JOIN warehouses w ON w.id = sl.warehouse_id
        WHERE sl.is_active = true AND w.is_active = true
          AND sl.aisle_code = 'OPEN' AND sl.rack_code = 'SHELF' AND sl.shelf_code = '01' AND sl.bin_code IS NULL
     ) x ORDER BY pri, ts DESC LIMIT 1`,
    [productId, variantId, subVariantId]
  )
  return r.rows[0]?.location_id ?? null
}

interface SaleMove {
  id: string
  batch_id: string | null
  quantity_change: string
  serial_number: string | null
  lot_number: string | null
  expiry_date: string | null
}

// Returns false when the line has no sale movements to reverse. Reverses the sale's units in the order they were sold,
// past those an earlier run put back (its serials, and as many units without one), up to `want` of them (all that are
// left when null). The serials it takes back go into `serials`.
export async function restoreTrackedLine(
  client: Client,
  orderId: string,
  productId: string,
  variantId: string | null,
  subVariantId: string | null,
  skipped: RestoreSkip[],
  want: number | null = null,
  serials: string[] = []
): Promise<boolean> {
  const moves = await client.query(
    `SELECT id, batch_id, quantity_change, serial_number, lot_number, expiry_date
       FROM inventory_transactions
      WHERE reference_type = 'order' AND reference_id = $4 AND transaction_type = 'sale' AND ${GRAIN}
      ORDER BY created_at, id`,
    [productId, variantId, subVariantId, orderId]
  )
  const sold = moves.rows as SaleMove[]
  if (sold.length === 0) return false

  const back = (
    await client.query(
      `SELECT quantity_change, serial_number FROM inventory_transactions
        WHERE reference_type = 'order' AND reference_id = $4 AND transaction_type = 'return' AND ${GRAIN}`,
      [productId, variantId, subVariantId, orderId]
    )
  ).rows as Array<{ quantity_change: string; serial_number: string | null }>
  const serialsBack = new Set(back.filter(r => r.serial_number).map(r => String(r.serial_number)))
  let skip = back.filter(r => !r.serial_number).reduce((sum, r) => sum + (parseFloat(r.quantity_change) || 0), 0)
  let room = want ?? Infinity
  const rows: SaleMove[] = []
  for (const m of sold) {
    if (!(room > EPS)) break
    const q = Math.abs(parseFloat(m.quantity_change) || 0)
    if (m.serial_number) {
      if (serialsBack.has(m.serial_number) || q > room + EPS) continue
      rows.push(m)
      room -= q
      continue
    }
    const past = Math.min(skip, q)
    skip -= past
    const take = Math.min(q - past, room)
    if (!(take > EPS)) continue
    rows.push(take === q ? m : { ...m, quantity_change: String(-Math.round(take * 1e6) / 1e6) })
    room -= take
  }
  serials.push(...rows.map(m => m.serial_number).filter((x): x is string => !!x))
  if (rows.length === 0) return true

  if (!(await grainIsLeaf(client, productId, variantId, subVariantId))) {
    skipped.push({
      product_id: productId,
      variant_id: variantId,
      sub_variant_id: subVariantId,
      reason: 'grain no longer holds stock; units were not restocked',
    })
    return true
  }

  // Group by the batch the sale consumed. A batch the sale emptied was deleted (its
  // id is NULL on the ledger now), so it is recreated from the snapshot.
  const groups = new Map<
    string,
    { batchId: string | null; lot: string | null; expiry: string | null; rows: SaleMove[] }
  >()
  for (const m of rows) {
    const key = m.batch_id || `lot:${m.lot_number ?? ''}|${m.expiry_date ?? ''}`
    const g = groups.get(key) || { batchId: m.batch_id, lot: m.lot_number, expiry: m.expiry_date, rows: [] }
    g.rows.push(m)
    groups.set(key, g)
  }

  let location: string | null | undefined
  for (const g of groups.values()) {
    const total = g.rows.reduce((s, m) => s + Math.abs(parseFloat(m.quantity_change) || 0), 0)
    let batchId = g.batchId
    let before = 0
    if (batchId) {
      const br = await client.query(`SELECT quantity_remaining FROM product_batches WHERE id = $1 FOR UPDATE`, [
        batchId,
      ])
      if (br.rows[0]) before = parseFloat(br.rows[0].quantity_remaining) || 0
      else batchId = null
    }
    if (batchId) {
      await client.query(
        `UPDATE product_batches SET quantity_remaining = quantity_remaining + $1, updated_at = NOW() WHERE id = $2`,
        [total, batchId]
      )
    } else {
      if (location === undefined) location = await fallbackLocation(client, productId, variantId, subVariantId)
      const ins = await client.query(
        `INSERT INTO product_batches
           (product_id, variant_id, sub_variant_id, lot_number, expiry_date, quantity, quantity_remaining, location_id, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8) RETURNING id`,
        [productId, variantId, subVariantId, g.lot, g.expiry, total, location, `Recreated on return of ${orderId}`]
      )
      batchId = ins.rows[0]?.id ?? null
      const serials = g.rows.map(m => m.serial_number).filter((s): s is string => !!s)
      if (batchId && serials.length > 0) {
        await client.query(
          `UPDATE product_serials SET batch_id = $1, updated_at = NOW() WHERE order_id = $2 AND serial_number = ANY($3::text[])`,
          [batchId, orderId, serials]
        )
      }
    }
    let running = before
    for (const m of g.rows) {
      const q = Math.abs(parseFloat(m.quantity_change) || 0)
      await logStockMovement(client as any, {
        productId,
        variantId,
        subVariantId,
        transactionType: 'return',
        quantityChange: q,
        referenceType: 'order',
        referenceId: orderId,
        currentStock: running,
        batchId,
        lotNumber: g.lot,
        expiryDate: g.expiry,
        serialNumber: m.serial_number ?? null,
      })
      running += q
    }
  }
  return true
}

export async function restoreOrderStock(orderId: string, txClient?: PoolClient, only?: ReturnedLine[]): Promise<{ skipped: RestoreSkip[] }> {
  const skipped: RestoreSkip[] = []
  // What came back of each line, in the units it was sold in; without a list, every line in full.
  const cameBack = only ? new Map(only.map(l => [String(l.orderItemId), Number(l.quantity) || 0])) : null
  const run = async (client: PoolClient) => {
    const itemsResult = await client.query(
      `SELECT id, product_id, variant_id, sub_variant_id, quantity, buy_unit,
              COALESCE(warehouse_id, (SELECT warehouse_id FROM orders WHERE id = $1)) AS warehouse_id
         FROM order_items WHERE order_id = $1 AND is_digital = FALSE`,
      [orderId]
    )
    const grainOf = (r: any) => `${r.product_id}:${r.variant_id || ''}:${r.sub_variant_id || ''}`
    // A return touches only the grains of the lines that came back; a cancellation every line.
    const grains = new Set<string>(itemsResult.rows.filter((r: any) => !cameBack || (cameBack.get(String(r.id)) ?? 0) > 0).map(grainOf))
    const inPlay = itemsResult.rows.filter((r: any) => grains.has(grainOf(r)))

    // What earlier runs put back of each grain, read before this run logs its own: only the rest can come back.
    const backBefore = new Map<string, number>()
    const soldBefore = new Map<string, number>()
    for (const r of inPlay) {
      const grain = grainOf(r)
      if (backBefore.has(grain)) continue
      const done = await client.query(
        `SELECT COALESCE(SUM(quantity_change) FILTER (WHERE transaction_type = 'return'), 0) AS back,
                COALESCE(-SUM(quantity_change) FILTER (WHERE transaction_type = 'sale'), 0) AS sold
           FROM inventory_transactions
          WHERE reference_type = 'order' AND reference_id = $4 AND transaction_type IN ('sale', 'return') AND ${GRAIN}`,
        [r.product_id, r.variant_id || null, r.sub_variant_id || null, orderId]
      )
      backBefore.set(grain, parseFloat(done.rows[0]?.back) || 0)
      soldBefore.set(grain, parseFloat(done.rows[0]?.sold) || 0)
    }

    // Each line in the stock's units: what it took (whole) and what comes back of it now (qty).
    const plan: Array<{ item: any; variantId: string | null; subVariantId: string | null; grain: string; whole: number; qty: number; tracked: boolean }> = []
    for (const item of inPlay) {
      const rawQty = parseFloat(item.quantity)
      const variantId: string | null = item.variant_id || null
      const subVariantId: string | null = item.sub_variant_id || null

      const unitRow = await client.query<{ factor: string; dimension: string }>(LINE_UNIT_SQL, [
        item.buy_unit,
        item.product_id,
        variantId,
        subVariantId,
      ])
      const u = unitRow.rows[0]
      const toBase = (q: number) => (u?.dimension === 'count' && u?.factor ? q * parseFloat(u.factor) : q)

      const flags = await client.query<{ perishable: boolean; serialized: boolean }>(
        'SELECT perishable, serialized FROM products WHERE id = $1',
        [item.product_id]
      )
      const tracked = !!flags.rows[0]?.perishable || !!flags.rows[0]?.serialized
      const back = cameBack ? Math.min(cameBack.get(String(item.id)) ?? 0, rawQty) : rawQty
      plan.push({ item, variantId, subVariantId, grain: grainOf(item), whole: toBase(rawQty), qty: toBase(back), tracked })
    }
    // A grain gives back at most what is still out: what the ledger shows taken (corrections too), else what its lines
    // took, less what went back before.
    const left = new Map<string, number>()
    for (const p of plan) left.set(p.grain, (left.get(p.grain) ?? -(backBefore.get(p.grain) ?? 0)) + p.whole)
    for (const [grain, sold] of soldBefore) if (sold > EPS) left.set(grain, sold - (backBefore.get(grain) ?? 0))
    const lines = plan.filter(p => p.qty > 0).map(p => p.item)
    const trackedDone = new Set<string>()
    const serials: string[] = []

    for (const { item, variantId, subVariantId, grain, qty: asked, tracked } of plan) {
      if (!(asked > 0)) continue
      // A tracked restore reverses the grain's sale movements, so one pass per grain: all that is left, or what came back.
      if (tracked && trackedDone.has(grain)) continue
      const want = cameBack ? plan.filter(p => p.grain === grain).reduce((sum, p) => sum + p.qty, 0) : null
      if (tracked && (await restoreTrackedLine(client, orderId, item.product_id, variantId, subVariantId, skipped, want, serials))) {
        trackedDone.add(grain)
        continue
      }
      const qty = Math.min(asked, Math.max(0, left.get(grain) ?? 0))
      if (!(qty > EPS)) continue
      left.set(grain, (left.get(grain) ?? 0) - qty)

      let stockBefore = 0
      if (subVariantId) {
        const row = await client.query<{ inventory_quantity: string; is_active: boolean }>(
          `SELECT inventory_quantity, is_active FROM product_sub_variants WHERE id = $1 FOR UPDATE`,
          [subVariantId]
        )
        if (!row.rows[0] || row.rows[0].is_active === false) {
          skipped.push({
            product_id: item.product_id,
            variant_id: variantId,
            sub_variant_id: subVariantId,
            reason: row.rows[0] ? 'sub-variant is no longer active' : 'sub-variant no longer exists',
          })
          continue
        }
        stockBefore = parseFloat(row.rows[0]?.inventory_quantity ?? '0') || 0
        await client.query(
          `UPDATE product_sub_variants SET inventory_quantity = inventory_quantity + $1 WHERE id = $2`,
          [qty, subVariantId]
        )
      } else if (variantId) {
        const row = await client.query<{ inventory_quantity: string; is_active: boolean }>(
          `SELECT inventory_quantity, is_active FROM product_variants WHERE id = $1 FOR UPDATE`,
          [variantId]
        )
        if (!row.rows[0] || row.rows[0].is_active === false) {
          skipped.push({
            product_id: item.product_id,
            variant_id: variantId,
            sub_variant_id: null,
            reason: row.rows[0] ? 'variant is no longer active' : 'variant no longer exists',
          })
          continue
        }
        stockBefore = parseFloat(row.rows[0]?.inventory_quantity ?? '0') || 0
        await client.query(`UPDATE product_variants SET inventory_quantity = inventory_quantity + $1 WHERE id = $2`, [
          qty,
          variantId,
        ])
      } else {
        const row = await client.query<{ inventory_quantity: string }>(
          `SELECT inventory_quantity FROM products WHERE id = $1 FOR UPDATE`,
          [item.product_id]
        )
        stockBefore = parseFloat(row.rows[0]?.inventory_quantity ?? '0') || 0
        await client.query(`UPDATE products SET inventory_quantity = inventory_quantity + $1 WHERE id = $2`, [
          qty,
          item.product_id,
        ])
      }

      await logStockMovement(client, {
        productId: item.product_id,
        variantId,
        subVariantId,
        transactionType: 'return',
        quantityChange: qty,
        referenceType: 'order',
        referenceId: orderId,
        currentStock: stockBefore,
      })
      // Tracked stock is shelved from its batches below.
      if (!tracked)
        await restoreNonPerishableShelfStock(client, item.product_id, variantId, subVariantId, qty, item.warehouse_id, orderId)
    }

    // Serials come back to stock only where stock can still be held; the rest are
    // marked returned so they never reappear as sellable at a retired grain. A return takes back only its own.
    const mine = cameBack ? ` AND ps.serial_number = ANY($2::text[])` : ''
    const serialParams = cameBack ? [orderId, serials] : [orderId]
    await client.query(
      `UPDATE product_serials ps SET status = 'in_stock', order_id = NULL, sold_at = NULL, updated_at = NOW()
        WHERE ps.order_id = $1 AND ps.status = 'sold'${mine} AND ${SERIAL_GRAIN_IS_LEAF}`,
      serialParams
    )
    const retired = await client.query<{
      product_id: string
      variant_id: string | null
      sub_variant_id: string | null
    }>(
      `UPDATE product_serials ps SET status = 'returned', returned_at = NOW(), updated_at = NOW()
        WHERE ps.order_id = $1 AND ps.status = 'sold'${mine} AND NOT (${SERIAL_GRAIN_IS_LEAF})
        RETURNING ps.product_id, ps.variant_id, ps.sub_variant_id`,
      serialParams
    )
    const seen = new Set(skipped.map(s => `${s.product_id}:${s.variant_id || ''}:${s.sub_variant_id || ''}`))
    for (const r of retired.rows) {
      const key = `${r.product_id}:${r.variant_id || ''}:${r.sub_variant_id || ''}`
      if (seen.has(key)) continue
      seen.add(key)
      skipped.push({
        product_id: r.product_id,
        variant_id: r.variant_id,
        sub_variant_id: r.sub_variant_id,
        reason: 'serials returned to a retired grain; marked returned, not restocked',
      })
    }

    // Sync shelf_stock for perishable/serialized products
    const synced = new Set<string>()
    for (const item of lines) {
      if (!item.product_id) continue
      const perishRow = await client.query<{ perishable: boolean; serialized: boolean }>(
        'SELECT perishable, serialized FROM products WHERE id = $1',
        [item.product_id]
      )
      if (!perishRow.rows[0]?.perishable && !perishRow.rows[0]?.serialized) continue
      const key = `${item.product_id}:${item.variant_id || ''}:${item.sub_variant_id || ''}`
      if (synced.has(key)) continue
      synced.add(key)
      await syncPerishableStock(client, item.product_id, item.variant_id || null, item.sub_variant_id || null)
    }

    // If inventory_sync is ON, re-derive stock_status from the restored quantities
    // (once per product, deduped). No-op when OFF. Perishable/serialized grains were
    // already re-derived via syncPerishableStock above; this covers plain products
    // and is idempotent for the rest.
    const statusSynced = new Set<string>()
    for (const item of lines) {
      if (!item.product_id || statusSynced.has(item.product_id)) continue
      statusSynced.add(item.product_id)
      await recomputeStockStatusForProduct(client, item.product_id)
    }
  }
  // Inside the caller's transaction when given one (marketplace order updates).
  await (txClient ? run(txClient) : withTransaction(run))
  return { skipped }
}
