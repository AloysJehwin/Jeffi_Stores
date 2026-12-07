import { queryOne, withTransaction } from '@/lib/shared/db'
import { markRolledBack, restoreSnapshot, type Actor, type Db, type SnapshotColumns } from '@/lib/catalog/controls-log'

// Stock settings changed in bulk: admin Controls, and the stock sync Site Controls forces on every product.

export const STOCK_CHOICES = ['keep', 'computed', 'In Stock', 'Low Stock', 'Out of Stock'] as const
export type StockChoice = (typeof STOCK_CHOICES)[number]
export interface StockLevels {
  products: StockChoice
  variants: StockChoice
  subs: StockChoice
}

export const ALL_COMPUTED: StockLevels = { products: 'computed', variants: 'computed', subs: 'computed' }
/** Log operation for the stock sync Site Controls forces on every product. */
export const FORCED_STOCK_SYNC = 'force_stock_sync'
export const SYNC_COLUMNS: SnapshotColumns = { products: ['inventory_sync', 'stock_status'], variants: ['stock_status'], subs: ['stock_status'] }

/** Reads `{ products, variants, subs }`; a missing level takes the fallback, an unknown choice gives null. */
export function parseStockLevels(value: unknown, fallback: StockChoice): StockLevels | null {
  const v = (value ?? {}) as Partial<Record<keyof StockLevels, unknown>>
  const levels = {
    products: v.products ?? fallback,
    variants: v.variants ?? fallback,
    subs: v.subs ?? fallback,
  }
  return Object.values(levels).every(c => (STOCK_CHOICES as readonly unknown[]).includes(c)) ? (levels as StockLevels) : null
}

/** Stock tracking never applies to digital products. */
export async function physicalProductIds(db: Db, ids: string[]): Promise<string[]> {
  const r = await db.query(`SELECT id FROM products WHERE id = ANY($1::uuid[]) AND NOT COALESCE(is_digital, FALSE)`, [ids])
  return r.rows.map(x => x.id)
}

// Same bands as deriveStockStatus, with each product's own threshold.
const computed = (qty: string) => `CASE WHEN COALESCE(${qty}, 0) <= 0 THEN 'Out of Stock'
  WHEN p.low_stock_threshold IS NOT NULL AND COALESCE(${qty}, 0) <= p.low_stock_threshold THEN 'Low Stock'
  ELSE 'In Stock' END`

// A parent's quantity is the sum of its active children when it has any.
const VARIANT_QTY = `CASE WHEN EXISTS (SELECT 1 FROM product_sub_variants s WHERE s.variant_id = pv.id AND s.is_active)
  THEN (SELECT SUM(s.inventory_quantity) FROM product_sub_variants s WHERE s.variant_id = pv.id AND s.is_active)
  ELSE pv.inventory_quantity END`
const PRODUCT_QTY = `CASE WHEN EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active)
  THEN (SELECT SUM(v.inventory_quantity) FROM product_variants v WHERE v.product_id = p.id AND v.is_active)
  ELSE p.inventory_quantity END`

/** Sets each level's stock status for these products: a fixed value, one computed from unit counts, or untouched. */
export async function applyStockLevels(db: Db, ids: string[], levels: StockLevels): Promise<void> {
  const set = (choice: StockChoice, qty: string) => (choice === 'computed' ? computed(qty) : '$2')
  const params = (choice: StockChoice) => (choice === 'computed' ? [ids] : [ids, choice])
  if (levels.subs !== 'keep') {
    await db.query(
      `UPDATE product_sub_variants sv SET stock_status = ${set(levels.subs, 'sv.inventory_quantity')}, updated_at = NOW()
         FROM product_variants pv JOIN products p ON p.id = pv.product_id
        WHERE pv.id = sv.variant_id AND p.id = ANY($1::uuid[])`,
      params(levels.subs)
    )
  }
  if (levels.variants !== 'keep') {
    await db.query(
      `UPDATE product_variants pv SET stock_status = ${set(levels.variants, VARIANT_QTY)}, updated_at = NOW()
         FROM products p WHERE p.id = pv.product_id AND p.id = ANY($1::uuid[])`,
      params(levels.variants)
    )
  }
  if (levels.products !== 'keep') {
    await db.query(
      `UPDATE products p SET stock_status = ${set(levels.products, PRODUCT_QTY)}, updated_at = NOW() WHERE p.id = ANY($1::uuid[])`,
      params(levels.products)
    )
  }
}

const OPEN_FORCED = `operation = '${FORCED_STOCK_SYNC}' AND NOT is_rollback AND rolled_back_at IS NULL`

/** Products whose stock settings "Restore previous stock settings" would put back. */
export async function countRestorableStockSync(): Promise<number> {
  const r = await queryOne<{ n: number }>(
    `SELECT count(DISTINCT pid)::int AS n FROM controls_operation_log, unnest(product_ids) AS pid WHERE ${OPEN_FORCED}`
  )
  return r?.n ?? 0
}

/** Puts every product the forced sync switched back to how it was; newest entry first, so the oldest values win. */
export async function restoreForcedStockSync(actor: Actor): Promise<{ restored: number }> {
  return withTransaction(async client => {
    const logs = await client.query(
      `SELECT id, operation, product_ids::text[] AS product_ids, snapshot FROM controls_operation_log
        WHERE ${OPEN_FORCED} ORDER BY applied_at DESC FOR UPDATE`
    )
    const products = new Set<string>()
    for (const log of logs.rows) {
      await restoreSnapshot(client, log.snapshot)
      await markRolledBack(client, log, log.product_ids, actor)
      for (const id of log.product_ids) products.add(id)
    }
    return { restored: products.size }
  })
}
