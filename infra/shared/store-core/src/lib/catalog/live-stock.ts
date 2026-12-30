// Stock is never served from the cache: these read it fresh and lay it over cached product rows.
// Order and stock writers outside the Next apps (document-service) cannot invalidate anyway.
import { queryMany, queryOne } from '@/lib/shared/db'
import { VARIANT_STOCK_TOTAL_SQL } from '@/lib/queries'

type Row = Record<string, any>

// The listing counts a variant in stock by its own status; the home rows look into sub-variants.
const LISTING_VARIANT_TOTAL_SQL = `COALESCE((SELECT COUNT(CASE WHEN pv.stock_status != 'Out of Stock' THEN 1 END)
  FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true), 0)`

async function withRowStock<T extends Row>(products: T[], variantTotalSql: string): Promise<T[]> {
  if (!products.length) return products
  const rows = await queryMany<Row>(
    `SELECT p.id, p.inventory_quantity, p.stock_status, ${variantTotalSql} AS variant_stock_total
     FROM products p WHERE p.id = ANY($1)`,
    [products.map(p => p.id)]
  )
  const live = new Map(rows.map(r => [r.id, r]))
  return products.map(p => {
    const now = live.get(p.id)
    if (!now) return p
    return { ...p, inventory_quantity: now.inventory_quantity, stock_status: now.stock_status, variant_stock_total: now.variant_stock_total }
  })
}

/** Listing rows: the product's own stock and its count of variants not out of stock. */
export const withListingStock = <T extends Row>(products: T[]) => withRowStock(products, LISTING_VARIANT_TOTAL_SQL)

/** Home product rows. */
export const withCardStock = <T extends Row>(products: T[]) => withRowStock(products, VARIANT_STOCK_TOTAL_SQL)

/** A product page row: its stock and that of every variant and sub-variant. */
export async function withProductStock<T extends Row>(product: T): Promise<T> {
  const live = await queryOne<Row>(
    `SELECT p.inventory_quantity, p.stock_status, ${VARIANT_STOCK_TOTAL_SQL} AS variant_stock_total,
       (SELECT json_object_agg(pv.id, pv.stock_status) FROM product_variants pv WHERE pv.product_id = p.id) AS variants,
       (SELECT json_object_agg(sv.id, json_build_object('inventory_quantity', sv.inventory_quantity, 'stock_status', sv.stock_status))
          FROM product_sub_variants sv JOIN product_variants pv ON pv.id = sv.variant_id WHERE pv.product_id = p.id) AS sub_variants
     FROM products p WHERE p.id = $1`,
    [product.id]
  )
  if (!live) return product
  return {
    ...product,
    inventory_quantity: live.inventory_quantity,
    stock_status: live.stock_status,
    variant_stock_total: live.variant_stock_total,
    product_variants: (product.product_variants ?? []).map((v: Row) => ({
      ...v,
      stock_status: live.variants?.[v.id] ?? v.stock_status,
      sub_variants: (v.sub_variants ?? []).map((s: Row) => ({ ...s, ...(live.sub_variants?.[s.id] ?? {}) })),
    })),
  }
}

/** The facet panel's "in stock" count for the same products the other facets were counted over. */
export async function liveInStockCount(baseConditions: string[], baseParams: unknown[]): Promise<number> {
  const where = baseConditions.length ? baseConditions.join(' AND ') : 'TRUE'
  const row = await queryOne<{ count: string }>(
    `SELECT COUNT(*) AS count FROM products p WHERE p.is_active = true AND p.stock_status != 'Out of Stock' AND ${where}`,
    baseParams
  )
  return Number(row?.count ?? 0)
}
