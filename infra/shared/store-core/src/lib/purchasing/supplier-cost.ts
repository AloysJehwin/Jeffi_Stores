// A product's or an option's cost price follows its supplier's buying price until goods are received: from then on the
// receipts average it (updateWacOnReceive in document-service). A price somebody typed is never replaced. Sub-options
// have no cost price of their own.
import { supplierCostSql } from '@jeffi/api-contracts/src/list-price'
import type { Leaf } from './supplier-catalogue'

type Db = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }

/** What a leaf is bought at, per piece without tax: its preferred supplier's price, else the cheapest. */
export async function supplierCost(db: Db, leaf: Leaf): Promise<number | null> {
  if (leaf.sub_variant_id) return null
  const r = await db.query(
    `SELECT ROUND(x.cost / CASE WHEN x.gst_inclusive THEN 1 + COALESCE(p.gst_percentage, 0) / 100 ELSE 1 END, 2) AS cost
       FROM (SELECT DISTINCT ON (ps.supplier_id) ps.product_id, ps.is_preferred, ps.gst_inclusive, ps.currency, ${supplierCostSql('ps')} AS cost
               FROM product_suppliers ps
              WHERE ps.product_id = $1 AND ps.variant_id IS NOT DISTINCT FROM $2::uuid AND ps.sub_variant_id IS NULL AND ps.is_active
              ORDER BY ps.supplier_id, ps.effective_date DESC, ps.created_at DESC) x
       JOIN products p ON p.id = x.product_id
      WHERE x.cost > 0 AND x.currency = public.store_currency()
      ORDER BY x.is_preferred DESC, 1 LIMIT 1`,
    [leaf.product_id, leaf.variant_id]
  )
  return Number(r.rows?.[0]?.cost) || null
}

/** After a change of the leaf's supplier prices; `before` is supplierCost() from before it. */
export async function costFollowsSupplier(db: Db, leaf: Leaf, before: number | null): Promise<void> {
  if (leaf.sub_variant_id) return
  const now = await supplierCost(db, leaf)
  if (!now) return
  await db.query(
    `UPDATE ${leaf.variant_id ? 'product_variants' : 'products'} SET cost_price = $3, updated_at = NOW()
      WHERE id = COALESCE($2::uuid, $1::uuid) AND cost_price IS DISTINCT FROM $3::numeric
        AND (COALESCE(cost_price, 0) = 0 OR cost_price = $4::numeric)
        AND NOT EXISTS (SELECT 1 FROM grn_items gi WHERE gi.product_id = $1::uuid AND gi.variant_id IS NOT DISTINCT FROM $2::uuid)`,
    [leaf.product_id, leaf.variant_id, now, before]
  )
}
