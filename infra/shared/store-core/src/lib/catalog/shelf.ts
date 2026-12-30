import { query, queryMany, queryOne, getClient, withTransaction } from '@/lib/shared/db'
import { recomputeStockStatusForProduct } from '@/lib/orders/inventory'
import { codeLockedSql, openShelfSql } from '@/lib/warehouses/open-shelf'
import { unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts/src/selling-units'

// Warehouses are written only through lib/warehouses/warehouses, which keeps each one's open shelf in step.
export interface Warehouse {
  id: string
  name: string
  code: string
  address: string | null
  is_active: boolean
  created_at: string
  code_locked?: boolean
}

export interface ShelfLocation {
  id: string
  warehouse_id: string
  warehouse_name?: string
  warehouse_code?: string
  aisle_code: string
  rack_code: string
  shelf_code: string
  bin_code: string | null
  display_code: string
  notes: string | null
  is_active: boolean
  is_open_shelf?: boolean
  created_at: string
  stock_count?: number
}

export interface ShelfStock {
  id: string
  location_id: string
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  quantity: number
  updated_at: string
  product_name?: string
  variant_name?: string | null
  sku?: string
  unit_label?: string | null
  /** The default unit's own name (box, pc, kg), for useUnitWords. */
  unit_name?: string | null
  unit_factor?: number | null
  unit_dimension?: string | null
  unit_meta?: Record<string, any> | null
  perishable?: boolean
  serialized?: boolean
  /** The line's stock and what all its shelves hold: the rest is not placed yet. */
  stock?: number | string | null
  shelved?: number | string | null
  /** A batch product's row above 0 without a batch here: its own count is shown, and it holds stock. */
  batch_missing?: boolean
}

export interface LocationBatch {
  id: string
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  lot_number: string | null
  manufacture_date: string | null
  expiry_date: string | null
  quantity_remaining: number
  serials?: string[]
}

function buildDisplayCode(
  warehouseCode: string,
  aisle: string,
  rack: string,
  shelf: string,
  bin?: string | null
): string {
  const parts = [warehouseCode, aisle, rack, shelf]
  if (bin) parts.push(bin)
  return parts.join('-')
}

export async function listWarehouses(): Promise<Warehouse[]> {
  return queryMany<Warehouse>(
    `SELECT w.id, w.name, w.code, w.address, w.is_active, w.created_at, ${codeLockedSql('w')} AS code_locked
     FROM warehouses w ORDER BY w.name ASC`
  )
}

export async function getWarehouse(id: string): Promise<Warehouse | null> {
  return queryOne<Warehouse>(`SELECT id, name, code, address, is_active, created_at FROM warehouses WHERE id = $1`, [
    id,
  ])
}

export async function listLocations(warehouseId?: string): Promise<ShelfLocation[]> {
  const where = warehouseId ? `WHERE sl.warehouse_id = $1` : ''
  const params = warehouseId ? [warehouseId] : []
  return queryMany<ShelfLocation>(
    `SELECT sl.id, sl.warehouse_id, w.name AS warehouse_name, w.code AS warehouse_code,
            sl.aisle_code, sl.rack_code, sl.shelf_code, sl.bin_code, sl.display_code,
            sl.notes, sl.is_active, sl.created_at,
            COALESCE((SELECT COUNT(DISTINCT product_id) FROM shelf_stock WHERE location_id = sl.id AND quantity > 0),0)::int AS stock_count,
            (sl.aisle_code = 'OPEN' AND sl.rack_code = 'SHELF' AND sl.shelf_code = '01' AND sl.bin_code IS NULL) AS is_open_shelf
     FROM shelf_locations sl
     JOIN warehouses w ON w.id = sl.warehouse_id
     ${where}
     ORDER BY sl.aisle_code, sl.rack_code, sl.shelf_code, sl.bin_code NULLS FIRST`,
    params
  )
}

export async function getOrCreateOpenShelf(warehouseId: string, warehouseCode: string): Promise<string> {
  const existing = await queryOne<{ id: string }>(
    `SELECT id FROM shelf_locations
     WHERE warehouse_id = $1 AND aisle_code = 'OPEN' AND rack_code = 'SHELF'
       AND shelf_code = '01' AND bin_code IS NULL`,
    [warehouseId]
  )
  if (existing) return existing.id
  const created = await queryOne<{ id: string }>(
    `INSERT INTO shelf_locations
       (warehouse_id, aisle_code, rack_code, shelf_code, bin_code, display_code, notes)
     VALUES ($1, 'OPEN', 'SHELF', '01', NULL, $2, 'Default open shelf')
     RETURNING id`,
    [warehouseId, `${warehouseCode}-OPEN`]
  )
  return created!.id
}

export async function getLocation(id: string): Promise<ShelfLocation | null> {
  return queryOne<ShelfLocation>(
    `SELECT sl.id, sl.warehouse_id, w.name AS warehouse_name, w.code AS warehouse_code,
            sl.aisle_code, sl.rack_code, sl.shelf_code, sl.bin_code, sl.display_code,
            sl.notes, sl.is_active, sl.created_at
     FROM shelf_locations sl JOIN warehouses w ON w.id = sl.warehouse_id
     WHERE sl.id = $1`,
    [id]
  )
}

export async function createLocation(
  warehouseId: string,
  aisle: string,
  rack: string,
  shelf: string,
  bin?: string | null,
  notes?: string | null
): Promise<ShelfLocation> {
  const wh = await queryOne<{ code: string }>(`SELECT code FROM warehouses WHERE id = $1`, [warehouseId])
  if (!wh) throw new Error('Warehouse not found')
  const displayCode = buildDisplayCode(wh.code, aisle.toUpperCase(), rack, shelf.toUpperCase(), bin)
  const row = await queryOne<ShelfLocation>(
    `INSERT INTO shelf_locations (warehouse_id, aisle_code, rack_code, shelf_code, bin_code, display_code, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [warehouseId, aisle.toUpperCase(), rack, shelf.toUpperCase(), bin ?? null, displayCode, notes ?? null]
  )
  if (!row) throw new Error('Insert failed')
  return row
}

export async function updateLocation(
  id: string,
  fields: Partial<Pick<ShelfLocation, 'aisle_code' | 'rack_code' | 'shelf_code' | 'bin_code' | 'notes' | 'is_active'>>
): Promise<ShelfLocation> {
  const current = await getLocation(id)
  if (!current) throw new Error('Location not found')

  const sets: string[] = []
  const params: unknown[] = []
  let idx = 1

  const aisle = fields.aisle_code ?? current.aisle_code
  const rack = fields.rack_code ?? current.rack_code
  const shelf = fields.shelf_code ?? current.shelf_code
  const bin = 'bin_code' in fields ? fields.bin_code : current.bin_code
  const newDisplayCode = buildDisplayCode(current.warehouse_code!, aisle.toUpperCase(), rack, shelf.toUpperCase(), bin)

  sets.push(`aisle_code = $${idx++}`)
  params.push(aisle.toUpperCase())
  sets.push(`rack_code = $${idx++}`)
  params.push(rack)
  sets.push(`shelf_code = $${idx++}`)
  params.push(shelf.toUpperCase())
  sets.push(`bin_code = $${idx++}`)
  params.push(bin ?? null)
  sets.push(`display_code = $${idx++}`)
  params.push(newDisplayCode)
  if (fields.notes !== undefined) {
    sets.push(`notes = $${idx++}`)
    params.push(fields.notes)
  }
  if (fields.is_active !== undefined) {
    sets.push(`is_active = $${idx++}`)
    params.push(fields.is_active)
  }

  params.push(id)
  const row = await queryOne<ShelfLocation>(
    `UPDATE shelf_locations SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`,
    params
  )
  if (!row) throw new Error('Location not found')
  return row
}

// Holds stock: a row above 0, a batch product's whose batch is missing too, or a batch with units left.
const HOLDS_SQL = `SELECT EXISTS (SELECT 1 FROM shelf_stock ss WHERE ss.location_id = ANY($1::uuid[]) AND ss.quantity > 0)
                OR EXISTS (SELECT 1 FROM product_batches pb WHERE pb.location_id = ANY($1::uuid[]) AND pb.quantity_remaining > 0)
                AS holds`

// Deletes locations that hold nothing, their empty rows with them; a batch product's rows are then rebuilt from its batches.
async function deleteEmptyLocations(ids: string[]): Promise<void> {
  await withTransaction(async c => {
    await c.query(`SELECT id FROM shelf_locations WHERE id = ANY($1::uuid[]) FOR UPDATE`, [ids])
    if ((await c.query(HOLDS_SQL, [ids])).rows[0]?.holds) throw new Error('Cannot delete location with stock assigned')
    const tracked = await c.query(
      `SELECT DISTINCT ss.product_id, ss.variant_id, ss.sub_variant_id FROM shelf_stock ss JOIN products p ON p.id = ss.product_id
        WHERE ss.location_id = ANY($1::uuid[]) AND (p.perishable OR p.serialized)`,
      [ids]
    )
    await c.query(`DELETE FROM shelf_locations WHERE id = ANY($1::uuid[])`, [ids])
    for (const g of tracked.rows) await syncPerishableStock(c, g.product_id, g.variant_id, g.sub_variant_id)
  })
}

export async function deleteLocation(id: string): Promise<void> {
  await deleteEmptyLocations([id])
}

/** A whole rack of a warehouse, when none of its shelves holds stock. The open shelf is never part of one. */
export async function deleteRack(warehouseId: string, aisle: string, rack: string): Promise<number> {
  const rows = await queryMany<{ id: string }>(
    `SELECT sl.id FROM shelf_locations sl
      WHERE sl.warehouse_id = $1 AND sl.aisle_code = $2 AND sl.rack_code = $3 AND NOT (${openShelfSql('sl.')})`,
    [warehouseId, aisle, rack]
  )
  if (rows.length) await deleteEmptyLocations(rows.map(r => r.id))
  return rows.length
}

/** A row that holds nothing: at 0, and a batch product's without batches here. Anything else is refused, a batch
 *  product's row above 0 without its batch too: deleting it would take that stock off. */
export async function deleteEmptyStock(
  locationId: string,
  g: { productId: string; variantId: string | null; subVariantId: string | null }
): Promise<boolean> {
  return withTransaction(async c => {
    const r = await c.query(
      `SELECT ss.id, ss.quantity, (p.perishable OR p.serialized) AS tracked,
              (SELECT COALESCE(SUM(pb.quantity_remaining), 0) FROM product_batches pb
                WHERE pb.location_id = ss.location_id AND pb.product_id = ss.product_id AND pb.quantity_remaining > 0
                  AND pb.variant_id IS NOT DISTINCT FROM ss.variant_id
                  AND pb.sub_variant_id IS NOT DISTINCT FROM ss.sub_variant_id) AS batched
         FROM shelf_stock ss JOIN products p ON p.id = ss.product_id
        WHERE ss.location_id = $1 AND ss.product_id = $2
          AND ss.variant_id IS NOT DISTINCT FROM $3::uuid AND ss.sub_variant_id IS NOT DISTINCT FROM $4::uuid
        FOR UPDATE OF ss`,
      [locationId, g.productId, g.variantId, g.subVariantId]
    )
    const row = r.rows[0]
    if (!row) return false
    const held = Math.max(parseFloat(row.quantity) || 0, row.tracked ? parseFloat(row.batched) || 0 : 0)
    if (held > 1e-6) throw new Error('This shelf still holds stock of it')
    await c.query(`DELETE FROM shelf_stock WHERE id = $1`, [row.id])
    if (row.tracked) await syncPerishableStock(c, g.productId, g.variantId, g.subVariantId)
    return true
  })
}

// Every row of a location in pieces, with the line's stock and what all its shelves hold, so the page can show what is
// not placed yet. A row that holds nothing is listed too, to be deleted; a batch product counts its batches here, and
// without one here shows its own count, marked as missing its batch.
export async function getStockAtLocation(locationId: string): Promise<ShelfStock[]> {
  return queryMany<ShelfStock>(
    `SELECT ss.id, ss.location_id, ss.product_id, ss.variant_id, ss.sub_variant_id,
            (CASE WHEN (p.perishable OR p.serialized) AND b.q > 0 THEN b.q ELSE ss.quantity END)::numeric AS quantity,
            ((p.perishable OR p.serialized) AND COALESCE(b.q, 0) <= 0 AND ss.quantity > 0) AS batch_missing,
            ss.updated_at,
            p.name AS product_name,
            p.perishable,
            p.serialized,
            COALESCE(ps.sub_variant_name || ' (' || pv.variant_name || ')', pv.variant_name) AS variant_name,
            COALESCE(ps.sku, pv.sku, p.sku) AS sku,
            COALESCE(pu.display_label, pu.unit) AS unit_label,
            pu.unit AS unit_name,
            pu.factor AS unit_factor,
            pu.dimension AS unit_dimension,
            pu.conversion_meta AS unit_meta,
            (CASE WHEN ss.sub_variant_id IS NOT NULL THEN ps.inventory_quantity
                  WHEN ss.variant_id IS NOT NULL THEN pv.inventory_quantity
                  ELSE p.inventory_quantity END)::numeric AS stock,
            (SELECT SUM(x.quantity) FROM shelf_stock x
              WHERE x.product_id = ss.product_id AND x.variant_id IS NOT DISTINCT FROM ss.variant_id
                AND x.sub_variant_id IS NOT DISTINCT FROM ss.sub_variant_id)::numeric AS shelved
     FROM shelf_stock ss
     JOIN products p ON p.id = ss.product_id
     LEFT JOIN product_variants pv ON pv.id = ss.variant_id
     LEFT JOIN product_sub_variants ps ON ps.id = ss.sub_variant_id
     LEFT JOIN LATERAL (
       SELECT SUM(pb.quantity_remaining) AS q FROM product_batches pb
        WHERE pb.product_id = ss.product_id AND pb.location_id = ss.location_id AND pb.quantity_remaining > 0
          AND pb.variant_id IS NOT DISTINCT FROM ss.variant_id AND pb.sub_variant_id IS NOT DISTINCT FROM ss.sub_variant_id) b ON TRUE
     LEFT JOIN LATERAL (
       SELECT u.* FROM product_units u
        WHERE ${unitScopeSql('u', 'ss.product_id', 'ss.variant_id', 'ss.sub_variant_id')}
        ORDER BY ${unitDefaultOrderSql('u')} LIMIT 1) pu ON TRUE
     WHERE ss.location_id = $1
     ORDER BY p.name, variant_name NULLS FIRST`,
    [locationId]
  )
}

export async function getBatchesAtLocation(locationId: string): Promise<LocationBatch[]> {
  return queryMany<LocationBatch>(
    `SELECT pb.id, pb.product_id, pb.variant_id, pb.sub_variant_id,
            pb.lot_number, pb.manufacture_date, pb.expiry_date, pb.quantity_remaining,
            CASE WHEN p.serialized THEN (
              SELECT COALESCE(json_agg(ps.serial_number ORDER BY ps.serial_number), '[]'::json)
              FROM product_serials ps
              WHERE ps.batch_id = pb.id AND ps.status = 'in_stock'
            ) ELSE '[]'::json END AS serials
     FROM product_batches pb
     JOIN products p ON p.id = pb.product_id
     WHERE pb.location_id = $1 AND pb.quantity_remaining > 0
     ORDER BY pb.expiry_date ASC NULLS LAST, pb.manufacture_date ASC NULLS LAST`,
    [locationId]
  )
}

export async function getStockForProduct(
  productId: string,
  variantId?: string | null,
  subVariantId?: string | null
): Promise<
  {
    location_id: string
    warehouse_id: string
    location_display_code: string
    quantity: number
    variant_id: string | null
    sub_variant_id: string | null
  }[]
> {
  return queryMany(
    `SELECT ss.location_id, sl.warehouse_id, sl.display_code AS location_display_code, ss.quantity::float8 AS quantity, ss.variant_id, ss.sub_variant_id
     FROM shelf_stock ss
     JOIN shelf_locations sl ON sl.id = ss.location_id
     WHERE ss.product_id = $1
       AND ($2::uuid IS NULL OR ss.variant_id = $2)
       AND ($3::uuid IS NULL OR ss.sub_variant_id = $3)
       AND ss.quantity > 0
     ORDER BY sl.display_code`,
    [productId, variantId ?? null, subVariantId ?? null]
  )
}

// Sets a grain's stock to its shelf total plus the sellable batches that lie on no shelf. Only for batch and serial
// products, whose shelves are rebuilt from their batches first: a plain product's unshelved units stand nowhere else.
export async function syncCentralInventory(
  client: any,
  productId: string,
  variantId: string | null,
  subVariantId: string | null
): Promise<void> {
  const totalRow = await client.query(
    `SELECT (SELECT COALESCE(SUM(quantity), 0) FROM shelf_stock
              WHERE product_id = $1
                AND ($2::uuid IS NULL OR variant_id = $2)
                AND ($3::uuid IS NULL OR sub_variant_id = $3))
          + (SELECT COALESCE(SUM(quantity_remaining), 0) FROM product_batches
              WHERE product_id = $1 AND location_id IS NULL
                AND ($2::uuid IS NULL OR variant_id = $2)
                AND ($3::uuid IS NULL OR sub_variant_id = $3)
                AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)) AS total`,
    [productId, variantId, subVariantId]
  )
  const total = parseFloat(totalRow.rows[0].total) || 0

  if (subVariantId) {
    // Sub-variant grain: write BOTH inventory_quantity and stock_status from its
    // shelf total, then CASCADE the rollup up to the parent variant and product so
    // the read-time totals stay consistent (getProduct rolls a variant up from its
    // active sub-variants, and the product from its active variants). Without this
    // cascade a sub-variant sale would leave the sub qty stale and the parent at 0.
    await client.query(
      `UPDATE product_sub_variants SET inventory_quantity = $1, stock_status = $2, updated_at = now() WHERE id = $3`,
      [total, total > 0 ? 'In Stock' : 'Out of Stock', subVariantId]
    )
    if (variantId) {
      await client.query(
        `UPDATE product_variants pv SET inventory_quantity = COALESCE(
           (SELECT SUM(sv.inventory_quantity) FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true), 0),
           updated_at = now()
         WHERE pv.id = $1`,
        [variantId]
      )
    }
    await client.query(
      `UPDATE products SET inventory_quantity = COALESCE(
         (SELECT SUM(inventory_quantity) FROM product_variants WHERE product_id = $1 AND is_active = true), 0),
         updated_at = now()
       WHERE id = $1`,
      [productId]
    )
  } else if (variantId) {
    await client.query(`UPDATE product_variants SET inventory_quantity = $1, updated_at = now() WHERE id = $2`, [
      total,
      variantId,
    ])
    // Roll the product up from its active variants (this variant has no sub-variants
    // at this grain, but the product total must still reflect all variants).
    await client.query(
      `UPDATE products SET inventory_quantity = COALESCE(
         (SELECT SUM(inventory_quantity) FROM product_variants WHERE product_id = $1 AND is_active = true), 0),
         updated_at = now()
       WHERE id = $1`,
      [productId]
    )
  } else {
    await client.query(`UPDATE products SET inventory_quantity = $1, updated_at = now() WHERE id = $2`, [
      total,
      productId,
    ])
  }

  // When the product's inventory_sync flag is ON, derive stock_status from the
  // freshly-written inventory_quantity at every grain (product/variant/sub-variant).
  // No-op when OFF, so manual status is preserved. The sub-variant branch above
  // still writes a binary status inline for back-compat; this overwrites it with the
  // threshold-aware value when sync is on, and — critically — also covers the
  // variant/product grains that the branches above leave untouched.
  await recomputeStockStatusForProduct(client, productId)
}

// For perishable products: recompute shelf_stock per location from product_batches,
// then sync inventory_quantity from the updated shelf_stock totals.
export async function syncPerishableStock(
  clientIn: any | null,
  productId: string,
  variantId: string | null,
  subVariantId: string | null
): Promise<void> {
  const ownClient = !clientIn
  const client = clientIn ?? (await getClient())
  try {
    if (ownClient) await client.query('BEGIN')

    // Sum quantity_remaining per location from the SELLABLE batches of this grain.
    // Expired lots stay on the shelf and in batch views for disposal, but they no
    // longer count as stock that can be sold.
    const batchTotalsRes = await client.query(
      `SELECT location_id, COALESCE(SUM(quantity_remaining), 0) AS total
       FROM product_batches
       WHERE product_id = $1
         AND (variant_id = $2 OR ($2 IS NULL AND variant_id IS NULL))
         AND (sub_variant_id = $3 OR ($3 IS NULL AND sub_variant_id IS NULL))
         AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)
       GROUP BY location_id`,
      [productId, variantId, subVariantId]
    )
    const batchTotals = batchTotalsRes as { rows: Array<{ location_id: string | null; total: string }> }

    // Get all existing shelf_stock rows for this product/variant
    const existingRes = await client.query(
      `SELECT id, location_id FROM shelf_stock
       WHERE product_id = $1
         AND (variant_id = $2 OR ($2 IS NULL AND variant_id IS NULL))
         AND (sub_variant_id = $3 OR ($3 IS NULL AND sub_variant_id IS NULL))`,
      [productId, variantId, subVariantId]
    )
    const existing = existingRes as { rows: Array<{ id: string; location_id: string }> }
    const existingMap = new Map<string | null, string>(
      existing.rows.map((r: { id: string; location_id: string }) => [r.location_id, r.id])
    )

    for (const row of batchTotals.rows) {
      const qty = parseFloat(row.total) || 0
      const locId = row.location_id
      // On no shelf: syncCentralInventory counts it.
      if (!locId) continue

      if (existingMap.has(locId)) {
        if (qty === 0) {
          await client.query('DELETE FROM shelf_stock WHERE id = $1', [existingMap.get(locId)])
        } else {
          await client.query('UPDATE shelf_stock SET quantity = $1, updated_at = now() WHERE id = $2', [
            qty,
            existingMap.get(locId),
          ])
        }
        existingMap.delete(locId)
      } else if (qty > 0) {
        await client.query(
          `INSERT INTO shelf_stock (location_id, product_id, variant_id, sub_variant_id, quantity)
           VALUES ($1, $2, $3, $4, $5)`,
          [locId, productId, variantId, subVariantId, qty]
        )
      }
    }

    // Remove shelf_stock rows for locations no longer in any batch
    for (const [, stockId] of existingMap) {
      await client.query('DELETE FROM shelf_stock WHERE id = $1', [stockId])
    }

    // Sync inventory_quantity from updated shelf_stock
    await syncCentralInventory(client, productId, variantId, subVariantId)

    if (ownClient) await client.query('COMMIT')
  } catch (err) {
    if (ownClient) {
      try {
        await client.query('ROLLBACK')
      } catch (_) {}
    }
    throw err
  } finally {
    if (ownClient) client.release()
  }
}

// A sale locks the row that holds the stock, then the bins. A shelf change takes them in the same order: its log row
// references the stock row, so with a bin locked first the two would wait for each other.
async function lockStock(
  client: any,
  productId: string,
  variantId: string | null,
  subVariantId: string | null
): Promise<void> {
  const table = subVariantId ? 'product_sub_variants' : variantId ? 'product_variants' : 'products'
  await client.query(`SELECT id FROM ${table} WHERE id = $1 FOR UPDATE`, [subVariantId || variantId || productId])
}

// Puts units into a bin, or takes them out with a negative change. The stock stays as it is: units on no shelf are in
// stock too. A receipt raises the stock itself; a loss is booked on the Inventory page.
export async function adjustStock(
  locationId: string,
  productId: string,
  variantId: string | null,
  subVariantId: string | null,
  quantityChange: number,
  reason: string,
  createdBy?: string | null
): Promise<ShelfStock> {
  const { getClient } = await import('@/lib/shared/db')
  const client = await getClient()
  try {
    await client.query('BEGIN')
    await lockStock(client, productId, variantId, subVariantId)

    const existing = await client.query(
      `SELECT id, quantity FROM shelf_stock
       WHERE location_id = $1 AND product_id = $2
         AND ($3::uuid IS NULL OR variant_id = $3) AND (variant_id IS NULL OR $3::uuid IS NOT NULL)
         AND ($4::uuid IS NULL OR sub_variant_id = $4) AND (sub_variant_id IS NULL OR $4::uuid IS NOT NULL)
       FOR UPDATE`,
      [locationId, productId, variantId, subVariantId]
    )

    let newQty: number
    let stockId: string

    if (existing.rows.length > 0) {
      newQty = Math.max(0, (parseFloat(existing.rows[0].quantity) || 0) + quantityChange)
      stockId = existing.rows[0].id
      if (newQty === 0) {
        await client.query(`DELETE FROM shelf_stock WHERE id = $1`, [existing.rows[0].id])
      } else {
        await client.query(`UPDATE shelf_stock SET quantity = $1, updated_at = now() WHERE id = $2`, [
          newQty,
          existing.rows[0].id,
        ])
      }
    } else {
      newQty = Math.max(0, quantityChange)
      const ins = await client.query(
        `INSERT INTO shelf_stock (location_id, product_id, variant_id, sub_variant_id, quantity)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [locationId, productId, variantId, subVariantId, newQty]
      )
      stockId = ins.rows[0].id
    }

    // The log counts whole units.
    await client.query(
      `INSERT INTO shelf_stock_transactions (location_id, product_id, variant_id, sub_variant_id, quantity_change, quantity_after, reason, created_by)
       VALUES ($1, $2, $3, $4, ROUND($5::numeric), ROUND($6::numeric), $7, $8)`,
      [locationId, productId, variantId, subVariantId, quantityChange, newQty, reason, createdBy ?? null]
    )

    await client.query('COMMIT')

    if (newQty === 0) {
      return {
        id: stockId,
        location_id: locationId,
        product_id: productId,
        variant_id: variantId,
        sub_variant_id: subVariantId,
        quantity: 0,
        updated_at: new Date().toISOString(),
        product_name: '',
        variant_name: null,
        sku: '',
      } as ShelfStock
    }
    const row = await queryOne<ShelfStock>(`SELECT * FROM shelf_stock WHERE id = $1`, [stockId])
    return row!
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

// The holding that covers a grain in one warehouse: its own row first, else the product-level row (routing's rule).
const COVERING_HOLDING = `SELECT id, stock_quantity FROM product_warehouses
   WHERE warehouse_id = $1 AND product_id = $2
     AND (variant_id IS NULL OR (variant_id = $3 AND (sub_variant_id IS NULL OR sub_variant_id = $4)))
   ORDER BY (variant_id IS NULL), (sub_variant_id IS NULL) LIMIT 1 FOR UPDATE`

// Stock that left one warehouse for another: move it between their holdings so order routing sees it.
// A holding without a count stays without one; the destination gets a row when none covers the grain.
async function shiftHolding(
  client: Awaited<ReturnType<typeof getClient>>,
  fromWarehouseId: string,
  toWarehouseId: string,
  productId: string,
  variantId: string | null,
  subVariantId: string | null,
  qty: number
): Promise<void> {
  const grain = [productId, variantId, subVariantId]
  const src = (await client.query(COVERING_HOLDING, [fromWarehouseId, ...grain])).rows[0] as
    | { id: string; stock_quantity: number | null }
    | undefined
  if (src?.stock_quantity != null) {
    await client.query(
      `UPDATE product_warehouses SET stock_quantity = GREATEST(0, stock_quantity - $2), updated_at = now() WHERE id = $1`,
      [src.id, qty]
    )
  }
  const dest = (await client.query(COVERING_HOLDING, [toWarehouseId, ...grain])).rows[0] as
    | { id: string; stock_quantity: number | null }
    | undefined
  if (dest) {
    if (dest.stock_quantity != null) {
      await client.query(`UPDATE product_warehouses SET stock_quantity = stock_quantity + $2, updated_at = now() WHERE id = $1`, [
        dest.id,
        qty,
      ])
    }
    return
  }
  await client.query(
    `INSERT INTO product_warehouses (warehouse_id, product_id, variant_id, sub_variant_id, stock_quantity) VALUES ($1, $2, $3, $4, $5)`,
    [toWarehouseId, ...grain, src?.stock_quantity != null ? qty : null]
  )
}

/** Moves stock between two locations, in the same warehouse or another one; crossWarehouse says which. */
export async function moveStock(
  fromLocationId: string,
  toLocationId: string,
  productId: string,
  variantId: string | null,
  subVariantId: string | null,
  qty: number,
  createdBy?: string | null
): Promise<{ crossWarehouse: boolean }> {
  if (qty <= 0) throw new Error('Quantity must be positive')
  if (fromLocationId === toLocationId) throw new Error('Source and destination must differ')

  const { getClient } = await import('@/lib/shared/db')
  const client = await getClient()
  try {
    await client.query('BEGIN')

    const locs = await client.query<{ id: string; warehouse_id: string; active: boolean }>(
      `SELECT sl.id, sl.warehouse_id, (sl.is_active AND w.is_active) AS active
         FROM shelf_locations sl JOIN warehouses w ON w.id = sl.warehouse_id WHERE sl.id = ANY($1::uuid[])`,
      [[fromLocationId, toLocationId]]
    )
    const fromLoc = locs.rows.find(l => l.id === fromLocationId)
    const toLoc = locs.rows.find(l => l.id === toLocationId)
    if (toLoc && !toLoc.active) throw new Error('Destination location is inactive')
    const crossWarehouse = !!fromLoc && !!toLoc && fromLoc.warehouse_id !== toLoc.warehouse_id

    // Check if product is perishable
    const perishRow = await client.query<{ perishable: boolean }>('SELECT perishable FROM products WHERE id = $1', [
      productId,
    ])
    const isPerishable = perishRow.rows[0]?.perishable ?? false

    if (isPerishable) {
      // For perishable products: move batch records FIFO, then resync shelf_stock at both locations
      const batchRows = await client.query<{ id: string; quantity_remaining: string }>(
        `SELECT id, quantity_remaining FROM product_batches
         WHERE location_id = $1 AND product_id = $2
           AND (variant_id = $3 OR ($3 IS NULL AND variant_id IS NULL))
           AND (sub_variant_id = $4 OR ($4 IS NULL AND sub_variant_id IS NULL))
           AND quantity_remaining > 0
         ORDER BY expiry_date ASC NULLS LAST, manufacture_date ASC NULLS LAST, created_at ASC`,
        [fromLocationId, productId, variantId, subVariantId]
      )

      const totalAvail = batchRows.rows.reduce((s, r) => s + parseFloat(r.quantity_remaining), 0)
      if (totalAvail < qty) throw new Error('Insufficient stock at source location')

      let remaining = qty
      for (const batch of batchRows.rows) {
        if (remaining <= 0) break
        const avail = parseFloat(batch.quantity_remaining)
        const take = Math.min(avail, remaining)
        remaining -= take

        if (take === avail) {
          // Move entire batch to destination
          await client.query('UPDATE product_batches SET location_id = $1, updated_at = now() WHERE id = $2', [
            toLocationId,
            batch.id,
          ])
        } else {
          // Split: reduce source batch, insert new batch at destination
          await client.query(
            'UPDATE product_batches SET quantity_remaining = quantity_remaining - $1, updated_at = now() WHERE id = $2',
            [take, batch.id]
          )
          // Copy batch metadata to new destination batch
          await client.query(
            `INSERT INTO product_batches (product_id, variant_id, sub_variant_id, location_id, lot_number, manufacture_date, expiry_date, quantity_remaining, notes)
             SELECT product_id, variant_id, sub_variant_id, $1, lot_number, manufacture_date, expiry_date, $2, notes
             FROM product_batches WHERE id = $3`,
            [toLocationId, take, batch.id]
          )
        }
      }

      // Log transactions
      await client.query(
        `INSERT INTO shelf_stock_transactions (location_id, product_id, variant_id, sub_variant_id, quantity_change, quantity_after, reason, created_by)
         VALUES ($1, $2, $3, $4, ROUND($5::numeric), ROUND($6::numeric), 'move_out', $7)`,
        [fromLocationId, productId, variantId, subVariantId, -qty, totalAvail - qty, createdBy ?? null]
      )

      // Resync shelf_stock at both locations from updated batches
      await syncPerishableStock(client, productId, variantId, subVariantId)
    } else {
      // Non-perishable: move shelf_stock directly
      await lockStock(client, productId, variantId, subVariantId)
      const fromRow = await client.query(
        `SELECT id, quantity FROM shelf_stock
         WHERE location_id = $1 AND product_id = $2
           AND ($3::uuid IS NULL OR variant_id = $3) AND (variant_id IS NULL OR $3::uuid IS NOT NULL)
           AND ($4::uuid IS NULL OR sub_variant_id = $4) AND (sub_variant_id IS NULL OR $4::uuid IS NOT NULL)
         FOR UPDATE`,
        [fromLocationId, productId, variantId, subVariantId]
      )
      const held = parseFloat(fromRow.rows[0]?.quantity) || 0
      if (held < qty) throw new Error('Insufficient stock at source location')

      const newFromQty = held - qty
      if (newFromQty === 0) {
        await client.query(`DELETE FROM shelf_stock WHERE id = $1`, [fromRow.rows[0].id])
      } else {
        await client.query(`UPDATE shelf_stock SET quantity = $1, updated_at = now() WHERE id = $2`, [
          newFromQty,
          fromRow.rows[0].id,
        ])
      }
      await client.query(
        `INSERT INTO shelf_stock_transactions (location_id, product_id, variant_id, sub_variant_id, quantity_change, quantity_after, reason, created_by)
         VALUES ($1, $2, $3, $4, ROUND($5::numeric), ROUND($6::numeric), 'move_out', $7)`,
        [fromLocationId, productId, variantId, subVariantId, -qty, newFromQty, createdBy ?? null]
      )

      const toRow = await client.query(
        `SELECT id, quantity FROM shelf_stock
         WHERE location_id = $1 AND product_id = $2
           AND ($3::uuid IS NULL OR variant_id = $3) AND (variant_id IS NULL OR $3::uuid IS NOT NULL)
           AND ($4::uuid IS NULL OR sub_variant_id = $4) AND (sub_variant_id IS NULL OR $4::uuid IS NOT NULL)
         FOR UPDATE`,
        [toLocationId, productId, variantId, subVariantId]
      )
      let newToQty: number
      if (toRow.rows.length > 0) {
        newToQty = (parseFloat(toRow.rows[0].quantity) || 0) + qty
        await client.query(`UPDATE shelf_stock SET quantity = $1, updated_at = now() WHERE id = $2`, [
          newToQty,
          toRow.rows[0].id,
        ])
      } else {
        newToQty = qty
        await client.query(
          `INSERT INTO shelf_stock (location_id, product_id, variant_id, sub_variant_id, quantity)
           VALUES ($1, $2, $3, $4, $5)`,
          [toLocationId, productId, variantId, subVariantId, newToQty]
        )
      }
      await client.query(
        `INSERT INTO shelf_stock_transactions (location_id, product_id, variant_id, sub_variant_id, quantity_change, quantity_after, reason, created_by)
         VALUES ($1, $2, $3, $4, ROUND($5::numeric), ROUND($6::numeric), 'move_in', $7)`,
        [toLocationId, productId, variantId, subVariantId, qty, newToQty, createdBy ?? null]
      )
    }

    if (crossWarehouse) await shiftHolding(client, fromLoc!.warehouse_id, toLoc!.warehouse_id, productId, variantId, subVariantId, qty)

    await client.query('COMMIT')
    return { crossWarehouse }
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

// Takes a sale of a plain (not perishable, not serialized) product off the shelves, one bin at a time until the
// quantity is used up. The order is packing's: the warehouse the line ships from (else the default one), and there the
// fullest bin, the one its pick list names. Stock that was never shelved is no error.
// With the order or sale it is for, each bin is logged, so a cancel and the packing station know where the stock was.
// Pass an active transaction client, or null to run in a transaction of its own.
export async function decrementNonPerishableShelfStock(
  txClient: any | null,
  productId: string,
  variantId: string | null,
  subVariantId: string | null,
  qty: number,
  warehouseId?: string | null,
  referenceId?: string | null
): Promise<void> {
  if (qty <= 0) return
  const run = async (c: any) => {
    const bins = await c.query(
      `SELECT ss.id, ss.location_id, ss.quantity
       FROM shelf_stock ss
       JOIN shelf_locations sl ON sl.id = ss.location_id
       JOIN warehouses w ON w.id = sl.warehouse_id
       WHERE ss.product_id = $1
         AND (ss.variant_id = $2 OR ($2 IS NULL AND ss.variant_id IS NULL))
         AND (ss.sub_variant_id = $3 OR ($3 IS NULL AND ss.sub_variant_id IS NULL))
         AND ss.quantity > 0
       ORDER BY (sl.warehouse_id = $4) IS TRUE DESC, w.is_default DESC, ss.quantity DESC, sl.display_code
       FOR UPDATE OF ss`,
      [productId, variantId, subVariantId, warehouseId ?? null]
    )
    let left = qty
    for (const bin of bins.rows) {
      if (left <= 1e-6) break
      const held = parseFloat(bin.quantity) || 0
      const take = Math.min(held, left)
      left -= take
      await c.query(`UPDATE shelf_stock SET quantity = $1, updated_at = now() WHERE id = $2`, [held - take, bin.id])
      if (!referenceId) continue
      // The log counts whole units.
      await c.query(
        `INSERT INTO shelf_stock_transactions
           (location_id, product_id, variant_id, sub_variant_id, quantity_change, quantity_after, reason, reference_id)
         VALUES ($1, $2, $3, $4, ROUND($5::numeric), ROUND($6::numeric), 'sale', $7)`,
        [bin.location_id, productId, variantId, subVariantId, -take, held - take, referenceId]
      )
    }
    // A bin sold down to 0 goes, as in adjustStock and moveStock.
    await c.query(
      `DELETE FROM shelf_stock
       WHERE product_id = $1
         AND (variant_id = $2 OR ($2 IS NULL AND variant_id IS NULL))
         AND (sub_variant_id = $3 OR ($3 IS NULL AND sub_variant_id IS NULL))
         AND quantity <= 0`,
      [productId, variantId, subVariantId]
    )
  }
  await (txClient ? run(txClient) : withTransaction(run))
}

// Puts stock of a plain product back on the shelves, all of it in one bin: the one its order or sale took most from.
// Without a log of that, the bin touched last, or the open shelf when no bin is left.
// Call it once the central stock is back up, on the same transaction.
export async function restoreNonPerishableShelfStock(
  client: any,
  productId: string,
  variantId: string | null,
  subVariantId: string | null,
  qty: number,
  warehouseId?: string | null,
  referenceId?: string | null
): Promise<void> {
  if (qty <= 0) return
  const [table, id] = subVariantId
    ? ['product_sub_variants', subVariantId]
    : variantId
      ? ['product_variants', variantId]
      : ['products', productId]
  const central = await client.query(`SELECT inventory_quantity FROM ${table} WHERE id = $1`, [id])
  const stock = parseFloat(central.rows[0]?.inventory_quantity) || 0
  const bins = await client.query(
    `SELECT ss.location_id, ss.quantity
     FROM shelf_stock ss
     JOIN shelf_locations sl ON sl.id = ss.location_id
     JOIN warehouses w ON w.id = sl.warehouse_id
     WHERE ss.product_id = $1
       AND (ss.variant_id = $2 OR ($2 IS NULL AND ss.variant_id IS NULL))
       AND (ss.sub_variant_id = $3 OR ($3 IS NULL AND ss.sub_variant_id IS NULL))
     ORDER BY (sl.is_active AND w.is_active) DESC, (sl.warehouse_id = $4) IS TRUE DESC, ss.updated_at DESC,
              ss.quantity DESC, sl.display_code
     FOR UPDATE OF ss`,
    [productId, variantId, subVariantId, warehouseId ?? null]
  )
  const shelved = bins.rows.reduce((sum: number, b: any) => sum + (parseFloat(b.quantity) || 0), 0)
  // The shelves never hold more than the central stock, so a sale that took nothing off them puts nothing back.
  const quantity = Math.min(qty, stock - shelved)
  if (quantity <= 1e-6) return

  const sold = referenceId
    ? await client.query(
        `SELECT t.location_id FROM shelf_stock_transactions t
         JOIN shelf_locations sl ON sl.id = t.location_id
         JOIN warehouses w ON w.id = sl.warehouse_id
         WHERE t.reference_id = $1 AND t.reason = 'sale' AND t.product_id = $2
           AND (t.variant_id = $3 OR ($3 IS NULL AND t.variant_id IS NULL))
           AND (t.sub_variant_id = $4 OR ($4 IS NULL AND t.sub_variant_id IS NULL))
           AND sl.is_active AND w.is_active
         ORDER BY t.quantity_change LIMIT 1`,
        [referenceId, productId, variantId, subVariantId]
      )
    : null
  let locationId: string | undefined = sold?.rows[0]?.location_id ?? bins.rows[0]?.location_id
  if (!locationId) {
    // No bin while other units are in stock, or no shelf stock at all: these units weren't kept on the shelves.
    if (stock - qty > 1e-6) return
    const open = await client.query(
      `SELECT sl.id FROM shelf_locations sl
       JOIN warehouses w ON w.id = sl.warehouse_id
       WHERE ${openShelfSql('sl.')} AND sl.is_active AND w.is_active AND EXISTS (SELECT 1 FROM shelf_stock)
       ORDER BY (sl.warehouse_id = $1) IS TRUE DESC, w.is_default DESC, w.created_at
       LIMIT 1`,
      [warehouseId ?? null]
    )
    locationId = open.rows[0]?.id
  }
  if (locationId)
    await upsertShelfStock(client, { locationId, productId, variantId, subVariantId, quantity, mode: 'add' })
}

// Brings the bins of a product that just became plain in line with its central stock, each variant on its own: what is
// over comes off them as a sale does, what is missing goes into one.
export async function alignShelvesWithStock(client: any, productId: string): Promise<void> {
  const grains = await client.query(
    `SELECT ss.variant_id, ss.sub_variant_id, SUM(ss.quantity) AS shelved,
            COALESCE(MAX(sv.inventory_quantity), MAX(pv.inventory_quantity), MAX(p.inventory_quantity)) AS stock
     FROM shelf_stock ss
     JOIN products p ON p.id = ss.product_id
     LEFT JOIN product_variants pv ON pv.id = ss.variant_id
     LEFT JOIN product_sub_variants sv ON sv.id = ss.sub_variant_id
     WHERE ss.product_id = $1
     GROUP BY ss.variant_id, ss.sub_variant_id`,
    [productId]
  )
  for (const g of grains.rows) {
    const missing = (parseFloat(g.stock) || 0) - (parseFloat(g.shelved) || 0)
    if (missing > 0) await restoreNonPerishableShelfStock(client, productId, g.variant_id, g.sub_variant_id, missing)
    else await decrementNonPerishableShelfStock(client, productId, g.variant_id, g.sub_variant_id, -missing)
  }
}

/**
 * NULL-safe upsert of a single shelf_stock row (one row per location + product +
 * variant + sub_variant). Use this instead of a raw `INSERT ... ON CONFLICT ON
 * CONSTRAINT shelf_stock_unique`: that constraint does NOT fire on PG<15 when
 * variant_id/sub_variant_id IS NULL, so the upsert silently inserts a duplicate
 * (or, with the partial NULL-guard indexes in place, throws a unique violation).
 *
 * mode 'add' increments the existing quantity (adding stock to a bin that already
 * holds the product bumps the count); mode 'set' replaces it. A resulting
 * quantity of 0 deletes the row. Runs on the given client (caller's transaction).
 */
export async function upsertShelfStock(
  client: any,
  opts: {
    locationId: string
    productId: string
    variantId: string | null
    subVariantId: string | null
    quantity: number
    mode: 'add' | 'set'
  }
): Promise<void> {
  const { locationId, productId, variantId, subVariantId, mode } = opts
  // Guard against a non-finite quantity (e.g. parseFloat(undefined)/NaN upstream)
  // ever reaching the numeric column — a NaN here poisons every downstream SUM.
  const quantity = Number.isFinite(opts.quantity) ? opts.quantity : 0
  const existing = await client.query(
    `SELECT id, quantity FROM shelf_stock
     WHERE location_id = $1 AND product_id = $2
       AND (variant_id = $3 OR ($3::uuid IS NULL AND variant_id IS NULL))
       AND (sub_variant_id = $4 OR ($4::uuid IS NULL AND sub_variant_id IS NULL))`,
    [locationId, productId, variantId, subVariantId]
  )

  if (existing.rows.length > 0) {
    const current = parseFloat(existing.rows[0].quantity) || 0
    const next = mode === 'add' ? current + quantity : quantity
    if (next <= 0) {
      await client.query(`DELETE FROM shelf_stock WHERE id = $1`, [existing.rows[0].id])
    } else {
      await client.query(`UPDATE shelf_stock SET quantity = $1, updated_at = now() WHERE id = $2`, [
        next,
        existing.rows[0].id,
      ])
    }
  } else if (quantity > 0) {
    await client.query(
      `INSERT INTO shelf_stock (location_id, product_id, variant_id, sub_variant_id, quantity)
       VALUES ($1, $2, $3, $4, $5)`,
      [locationId, productId, variantId, subVariantId, quantity]
    )
  }
}
