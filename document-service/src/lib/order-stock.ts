import { logStockMovement } from './inventory'

// The parts of infra/shared/store-core/src/lib/orders/order-stock.ts a stock correction needs (lib/stock-correction.ts):
// putting back what an order's sale took of a batch- or serial-tracked grain. Kept in step with that file.

export interface RestoreSkip {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  reason: string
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
