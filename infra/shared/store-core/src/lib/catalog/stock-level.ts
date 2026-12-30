// The one change of a product's stock: the count of its line and its shelves move together, so the shelves never hold
// more than the stock and what they don't hold is "not placed yet". Pieces throughout, as stock is kept.
// Batch and serial products only change their count here: their shelves follow their batches (syncPerishableStock).
import { decrementNonPerishableShelfStock, restoreNonPerishableShelfStock, upsertShelfStock } from '@/lib/catalog/shelf'

export interface Grain {
  productId: string
  variantId: string | null
  subVariantId: string | null
}

/** A sale takes from the bins the packer picks from; a return goes back to the bin it came from. */
export type StockKind = 'sale' | 'channel_sale' | 'return' | 'purchase' | 'count' | 'correction' | 'import'

export interface StockChange {
  kind: StockKind
  /** Pieces to add; negative takes. */
  by?: number
  /** The stock as counted, instead of by. */
  to?: number
  /** The line's stock, already read FOR UPDATE on this transaction. */
  before?: number
  tracked?: boolean
  warehouseId?: string | null
  /** Where new units go. Without one they wait as not placed yet. */
  locationId?: string | null
  /** The order or sale: the shelf log names it and a return finds its bin by it. */
  referenceId?: string | null
}

const EPS = 1e-6
const GRAIN = `product_id = $1
  AND (variant_id = $2 OR ($2::uuid IS NULL AND variant_id IS NULL))
  AND (sub_variant_id = $3 OR ($3::uuid IS NULL AND sub_variant_id IS NULL))`

export function leafOf(g: Grain): { table: string; id: string } {
  if (g.subVariantId) return { table: 'product_sub_variants', id: g.subVariantId }
  if (g.variantId) return { table: 'product_variants', id: g.variantId }
  return { table: 'products', id: g.productId }
}

/** The pieces on all shelves of a line. */
export async function shelvedOf(client: any, g: Grain): Promise<number> {
  const r = await client.query(`SELECT COALESCE(SUM(quantity), 0)::text AS q FROM shelf_stock WHERE ${GRAIN}`, [
    g.productId,
    g.variantId,
    g.subVariantId,
  ])
  return parseFloat(r.rows[0]?.q) || 0
}

export async function changeStock(client: any, g: Grain, c: StockChange): Promise<{ before: number; after: number }> {
  const leaf = leafOf(g)
  let before = c.before
  if (before === undefined) {
    const r = await client.query(`SELECT inventory_quantity FROM ${leaf.table} WHERE id = $1 FOR UPDATE`, [leaf.id])
    before = parseFloat(r.rows[0]?.inventory_quantity) || 0
  }
  const delta = c.to !== undefined ? c.to - before : (c.by ?? 0)
  const after = before + delta
  // Only what takes stock is refused below zero: a return onto a stock already below zero brings it closer.
  if (!Number.isFinite(after) || (c.to !== undefined && c.to < -EPS) || (delta < 0 && after < -EPS))
    throw new RangeError(`Stock can't go below 0 (${after})`)
  if (Math.abs(delta) <= EPS) return { before, after: before }
  await client.query(
    `UPDATE ${leaf.table} SET inventory_quantity = inventory_quantity ${delta < 0 ? '-' : '+'} $1 WHERE id = $2`,
    [Math.abs(delta), leaf.id]
  )
  if (c.tracked) return { before, after }

  const { productId: p, variantId: v, subVariantId: s } = g
  if (delta < 0) {
    if (c.kind === 'sale' || c.kind === 'channel_sale')
      await decrementNonPerishableShelfStock(client, p, v, s, -delta, c.warehouseId, c.referenceId)
    else {
      // Nobody saw these leave a shelf: the units not placed go first, the shelves give up only what is over the stock.
      const over = (await shelvedOf(client, g)) - after
      if (over > EPS) await decrementNonPerishableShelfStock(client, p, v, s, over, c.warehouseId, null)
    }
  } else if (c.kind === 'return') {
    await restoreNonPerishableShelfStock(client, p, v, s, delta, c.warehouseId, c.referenceId)
  } else if (c.locationId) {
    const quantity = Math.min(delta, after - (await shelvedOf(client, g)))
    if (quantity > EPS)
      await upsertShelfStock(client, { locationId: c.locationId, productId: p, variantId: v, subVariantId: s, quantity, mode: 'add' })
  }
  return { before, after }
}
