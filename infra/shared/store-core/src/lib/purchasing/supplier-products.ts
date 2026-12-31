// A supplier's own products, a page at a time: what was bought from them gets here by itself, the rest a person
// or a price list added. The links are product_suppliers, the same rows the price list on the supplier's page edits.
import type { PoolClient } from 'pg'
import { queryMany, queryOne } from '@/lib/shared/db'
import { buildProductSearchClause } from '@/lib/catalog/search'
import { PRODUCTS_ENTITY } from '@/lib/filters/entities/products'
import { localizeForStaff, STAFF_PRODUCT_LINE } from '@/lib/i18n/content/staff'
import { productListOrder } from '@/lib/queries/catalog'
import {
  CATALOGUE_CTES, CATALOGUE_DAYS, CATALOGUE_FIELDS, CATALOGUE_FROM, ORDER_NOTE, catalogueRow, liveLink, onListSql, removeLink,
  sameLeafSql, type CatalogueRow, type Leaf,
} from './supplier-catalogue'
import { num } from './reorder'

/** How a product got on the list: bought before, on an order that never went out, added by a person, a price list. */
export type ProductOrigin = 'bought' | 'ordered' | 'added' | 'price_list'

export type SupplierProduct = Omit<CatalogueRow, 'id'> & {
  /** Its link; null for a product known from older orders alone. */
  id: string | null
  image_url: string | null
  /** Ex GST per base unit, on the latest order that went out. */
  last_bought_price: number | null
  last_bought_on: string | null
  origin: ProductOrigin
}

/** A product (or an option of one) that can be put on the list. */
export type PickableProduct = Leaf & {
  product_name: string
  variant_name: string | null
  sub_variant_name: string | null
  sku: string | null
  image_url: string | null
  /** On the list already. */
  listed: boolean
}

export interface ProductPage {
  q?: string
  page: number
  limit: number
}

/** The product list's filters (its query string) and sort, for choosing products. */
export interface PickFilters {
  filters?: URLSearchParams
  sort?: string | null
  dir?: string | null
}

export const MAX_ADD = 500
/** Most products "all that match" names in one answer. */
export const MAX_KEYS = 5000

const picture = (product: string, variant: string) => `COALESCE(
           (SELECT COALESCE(vi.thumbnail_url, vi.image_url) FROM variant_images vi WHERE vi.variant_id = ${variant}
            ORDER BY vi.is_primary DESC, vi.display_order LIMIT 1),
           (SELECT COALESCE(pi.thumbnail_url, pi.image_url) FROM product_images pi WHERE pi.product_id = ${product}
            ORDER BY pi.is_primary DESC, pi.display_order LIMIT 1))`

// $1 the supplier. `bought`: the last line of each leaf on the orders that went out to them. `listed`: their
// products, one row per leaf. Orders keep a link since August 2026; for a leaf bought before that, its last line stands in.
const LISTED = `
bought AS (
  SELECT DISTINCT ON (b.product_id, b.variant_id, b.sub_variant_id) b.*
  FROM (
    SELECT poi.product_id, CASE WHEN poi.sub_variant_id IS NULL THEN poi.variant_id END AS variant_id, poi.sub_variant_id,
           poi.unit_cost, poi.purchase_unit, poi.purchase_unit_factor, poi.supplier_sku, po.currency::text AS currency,
           po.order_date, po.created_at
    FROM purchase_orders po JOIN purchase_order_items poi ON poi.po_id = po.id
    WHERE po.supplier_id = $1 AND COALESCE(po.status, '') NOT IN ('draft', 'cancelled') AND poi.product_id IS NOT NULL
  ) b
  ORDER BY b.product_id, b.variant_id, b.sub_variant_id, b.order_date DESC, b.created_at DESC
),
link AS (
  SELECT DISTINCT ON (ps.product_id, ps.variant_id, ps.sub_variant_id) ps.*
  FROM product_suppliers ps
  WHERE ps.supplier_id = $1 AND ps.is_active = TRUE AND ${onListSql('ps')}
  ORDER BY ps.product_id, ps.variant_id, ps.sub_variant_id, ps.effective_date DESC, ps.created_at DESC
),
listed AS (
  SELECT l.id, l.product_id, l.variant_id, l.sub_variant_id, l.unit_cost, l.currency::text AS currency, l.gst_inclusive, l.moq,
         l.lead_time_days, l.is_preferred, l.purchase_unit, l.purchase_unit_factor, l.effective_date, l.notes, l.supplier_sku,
         l.list_price, l.discount_pct
  FROM link l
  UNION ALL
  SELECT NULL::uuid, b.product_id, b.variant_id, b.sub_variant_id, b.unit_cost, b.currency, FALSE, NULL::numeric,
         NULL::integer, FALSE, b.purchase_unit, b.purchase_unit_factor, b.order_date, NULL::text, b.supplier_sku,
         NULL::numeric, NULL::numeric
  FROM bought b
  JOIN products p ON p.id = b.product_id
  LEFT JOIN product_sub_variants sv ON sv.id = b.sub_variant_id
  LEFT JOIN product_variants pv ON pv.id = COALESCE(b.variant_id, sv.variant_id)
  WHERE NOT EXISTS (SELECT 1 FROM product_suppliers ps WHERE ps.supplier_id = $1 AND ${sameLeafSql('ps', 'b')})
    AND p.is_active = TRUE AND COALESCE(pv.is_active, TRUE) AND COALESCE(sv.is_active, TRUE)
    AND COALESCE(p.has_variants, FALSE) = (pv.id IS NOT NULL)
    AND (sv.id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM product_sub_variants x WHERE x.variant_id = pv.id AND x.is_active = TRUE))
)`

// $2 rows a page, $3 rows to skip.
const pageSql = (where: string) => `
WITH ${LISTED},
hit AS (
  SELECT l.*, p.name AS by_name, pv.variant_name AS by_variant, sv.sub_variant_name AS by_sub
  FROM listed l
  JOIN products p ON p.id = l.product_id
  LEFT JOIN product_sub_variants sv ON sv.id = l.sub_variant_id
  LEFT JOIN product_variants pv ON pv.id = COALESCE(l.variant_id, sv.variant_id)
  WHERE ${where}
),
c AS (
  SELECT * FROM hit
  ORDER BY by_name, by_variant NULLS FIRST, by_sub NULLS FIRST, product_id, variant_id, sub_variant_id
  LIMIT $2 OFFSET $3
),${CATALOGUE_CTES}
SELECT t.total, d.*
FROM (SELECT COUNT(*)::int AS total FROM hit) t
LEFT JOIN (
  SELECT ${CATALOGUE_FIELDS},
         ${picture('p.id', 'pv.id')} AS image_url,
         b.unit_cost AS last_bought_price, b.order_date::text AS last_bought_on,
         (SELECT h.source FROM product_suppliers h WHERE h.supplier_id = $1 AND h.source IS NOT NULL AND ${sameLeafSql('h', 'c')}
          ORDER BY h.created_at DESC LIMIT 1) AS source
  ${CATALOGUE_FROM}
  LEFT JOIN bought b ON ${sameLeafSql('b', 'c')}
) d ON TRUE
ORDER BY d.product_name, d.variant_name NULLS FIRST, d.sub_variant_name NULLS FIRST, d.product_id, d.variant_id, d.sub_variant_id`

// Every word of $<at> is in the name, the option or one of the codes.
const matches = (at: number) =>
  `CONCAT_WS(' ', p.name, pv.variant_name, sv.sub_variant_name, COALESCE(sv.sku, pv.sku, p.sku), l.supplier_sku) ILIKE ALL ($${at}::text[])`
const PRODUCTS_SQL = pageSql(matches(4))
// Only what sold lately can be suggested.
const SOLD_SQL = pageSql(`EXISTS (
    SELECT 1 FROM inventory_transactions it
    WHERE it.product_id = l.product_id AND it.transaction_type IN ('sale', 'return')
      AND it.created_at >= NOW() - INTERVAL '${CATALOGUE_DAYS} days')`)

// What can be bought: active products without options, and the options of the others, keyed as a link is.
const leaves = (where = 'TRUE') => `
  SELECT p.id AS product_id, NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id, NULL::uuid AS shown_variant_id,
         p.brand_id, p.name AS product_name, NULL::text AS variant_name, NULL::text AS sub_variant_name, p.sku
  FROM products p
  WHERE p.is_active = TRUE AND p.is_digital = FALSE AND COALESCE(p.has_variants, FALSE) = FALSE AND ${where}
  UNION ALL
  SELECT p.id, pv.id, NULL::uuid, pv.id, p.brand_id, p.name, pv.variant_name, NULL::text, COALESCE(pv.sku, p.sku)
  FROM product_variants pv JOIN products p ON p.id = pv.product_id
  WHERE p.is_active = TRUE AND p.is_digital = FALSE AND p.has_variants = TRUE AND pv.is_active = TRUE AND ${where}
    AND NOT EXISTS (SELECT 1 FROM product_sub_variants x WHERE x.variant_id = pv.id AND x.is_active = TRUE)
  UNION ALL
  SELECT p.id, NULL::uuid, sv.id, pv.id, p.brand_id, p.name, pv.variant_name, sv.sub_variant_name, COALESCE(sv.sku, pv.sku, p.sku)
  FROM product_sub_variants sv
  JOIN product_variants pv ON pv.id = sv.variant_id
  JOIN products p ON p.id = pv.product_id
  WHERE p.is_active = TRUE AND p.is_digital = FALSE AND p.has_variants = TRUE AND pv.is_active = TRUE AND sv.is_active = TRUE
    AND ${where}`

// Everything that can be bought, as the product list filters and orders it (entities/products.ts, productListOrder;
// Status left out, as pickers list active products only), one row per option. An option matches the search as the
// product list's search finds its product by name, or by the option's own code, or when every word is in its name,
// brand, options or code. $1 supplier, $2 limit, $3 offset, $4 the words; the filters, order and search follow.
function pickHits(raw: string, { filters, sort, dir }: PickFilters) {
  const q = raw.trim()
  const params: unknown[] = []
  const f = PRODUCTS_ENTITY.custom!.normalize(filters ?? new URLSearchParams())
  delete f.is_active
  const where = PRODUCTS_ENTITY.custom!.clauses(f, 5)
  params.push(...where.params)
  // Unsorted and unsearched: by name, as the list always was.
  const order = productListOrder(sort ? { sort, dir: dir ?? undefined, search: q } : q ? { search: q } : { sort: 'name', dir: 'asc' }, where.nextIdx)
  params.push(...order.params)
  const search = buildProductSearchClause(q, 'p.name', "concat_ws(' ', h.sku, pv.sku, p.sku)", 'p.search_vector', where.nextIdx + order.params.length)
  params.push(...search.params)
  const byWords = `CONCAT_WS(' ', br.name, h.product_name, h.variant_name, h.sub_variant_name, h.sku) ILIKE ALL ($4::text[])`
  const sql = `WITH ${LISTED},
m AS (
  SELECT p.id, row_number() OVER (${order.orderBy}) AS pos
  FROM products p
  LEFT JOIN categories c ON p.category_id = c.id
  LEFT JOIN categories pc ON c.parent_category_id = pc.id
  LEFT JOIN brands b ON p.brand_id = b.id
  WHERE ${['p.is_draft = false', ...where.conditions].join(' AND ')}
),
hit AS (
  SELECT h.*, m.pos, EXISTS (SELECT 1 FROM listed x WHERE ${sameLeafSql('x', 'h')}) AS listed
  FROM (${leaves('p.id IN (SELECT id FROM m)')}) h
  JOIN m ON m.id = h.product_id
  JOIN products p ON p.id = h.product_id
  LEFT JOIN product_variants pv ON pv.id = h.shown_variant_id
  LEFT JOIN brands br ON br.id = h.brand_id
  WHERE ${search.clause === 'TRUE' ? byWords : `(${search.clause}) OR ${byWords}`}
)`
  return { sql, params }
}

const asLeaf = (r: Leaf): Leaf => ({ product_id: r.product_id, variant_id: r.sub_variant_id ? null : r.variant_id, sub_variant_id: r.sub_variant_id })

const pickOrder = (a: string) => `${a}.pos, ${a}.variant_name NULLS FIRST, ${a}.sub_variant_name NULLS FIRST, ${a}.product_id, ${a}.variant_id, ${a}.sub_variant_id`

const words = (q = '') =>
  q.trim().split(/\s+/).filter(Boolean).slice(0, 10).map(w => `%${w.replace(/[\\%_]/g, '\\$&')}%`)
const str = (v: unknown) => (v == null || v === '' ? null : String(v))

function origin(r: Record<string, unknown>): ProductOrigin {
  if (r.source === 'manual') return 'added'
  if (r.source === 'price_list') return 'price_list'
  if (r.last_bought_on) return 'bought'
  return String(r.notes ?? '').startsWith(ORDER_NOTE) ? 'ordered' : 'added'
}

const supplierProduct = (r: Record<string, unknown>): SupplierProduct => ({
  ...catalogueRow(r),
  id: str(r.id),
  image_url: str(r.image_url),
  last_bought_price: r.last_bought_price == null ? null : num(r.last_bought_price),
  last_bought_on: str(r.last_bought_on),
  origin: origin(r),
})

// A page past the end still names the total, on a row without a product.
async function paged(sql: string, params: unknown[]) {
  const rows = await queryMany<Record<string, unknown>>(sql, params)
  const found = rows.filter(r => r.product_id)
  return { rows: await localizeForStaff(found, STAFF_PRODUCT_LINE), total: num(rows[0]?.total), free: num(rows[0]?.free) }
}

/** One page of the supplier's products, by name; `q` searches names, options and codes. */
export async function supplierProducts(supplierId: string, { q, page, limit }: ProductPage) {
  const r = await paged(PRODUCTS_SQL, [supplierId, limit, (page - 1) * limit, words(q)])
  return { rows: r.rows.map(supplierProduct), total: r.total }
}

/** Every product of the list that matches `q`, as the list orders them, for taking many off at once. */
export async function supplierProductLeaves(supplierId: string, q = ''): Promise<{ leaves: Leaf[]; more: number }> {
  const rows = await queryMany<Leaf & { total: number }>(
    `WITH ${LISTED}
SELECT l.product_id::text, l.variant_id::text, l.sub_variant_id::text, COUNT(*) OVER ()::int AS total
FROM listed l
JOIN products p ON p.id = l.product_id
LEFT JOIN product_sub_variants sv ON sv.id = l.sub_variant_id
LEFT JOIN product_variants pv ON pv.id = COALESCE(l.variant_id, sv.variant_id)
WHERE ${matches(2)}
ORDER BY p.name, pv.variant_name NULLS FIRST, sv.sub_variant_name NULLS FIRST, l.product_id, l.variant_id, l.sub_variant_id
LIMIT $3`,
    [supplierId, words(q), MAX_KEYS]
  )
  return { leaves: rows.map(asLeaf), more: Math.max(0, num(rows[0]?.total) - rows.length) }
}

/** How many products the supplier has. */
export async function supplierProductCount(supplierId: string) {
  return num((await queryOne<{ n: number }>(`WITH ${LISTED} SELECT COUNT(*)::int AS n FROM listed`, [supplierId]))?.n)
}

/** The supplier's products that should be ordered again now. */
export async function suggestedProducts(supplierId: string) {
  const r = await paged(SOLD_SQL, [supplierId, 1000, 0])
  return r.rows.map(supplierProduct).filter(p => p.live && p.suggested_qty)
}

/** One page of everything that can be bought, for choosing what to put on the supplier's list; `free` counts those that
 *  match and are not on it yet. */
export async function pickableProducts(supplierId: string, { q = '', page, limit }: ProductPage, pick: PickFilters = {}) {
  const { sql, params } = pickHits(q, pick)
  const r = await paged(
    `${sql},
shown AS (SELECT * FROM hit h ORDER BY ${pickOrder('h')} LIMIT $2 OFFSET $3)
SELECT t.total, t.free, d.*
FROM (SELECT COUNT(*)::int AS total, (COUNT(*) FILTER (WHERE NOT listed))::int AS free FROM hit) t
LEFT JOIN (SELECT s.*, ${picture('s.product_id', 's.shown_variant_id')} AS image_url FROM shown s) d ON TRUE
ORDER BY ${pickOrder('d')}`,
    [supplierId, limit, (page - 1) * limit, words(q), ...params]
  )
  const rows = r.rows.map(
    (x): PickableProduct => ({
      product_id: String(x.product_id),
      variant_id: str(x.variant_id),
      sub_variant_id: str(x.sub_variant_id),
      product_name: String(x.product_name ?? ''),
      variant_name: str(x.variant_name),
      sub_variant_name: str(x.sub_variant_name),
      sku: str(x.sku),
      image_url: str(x.image_url),
      listed: x.listed === true,
    })
  )
  return { rows, total: r.total, free: r.free }
}

/** Every product that matches and is not on the list yet, in the list's order, for "all that match". */
export async function pickableLeaves(supplierId: string, q = '', pick: PickFilters = {}): Promise<{ leaves: Leaf[]; more: number }> {
  const { sql, params } = pickHits(q, pick)
  const rows = await queryMany<Leaf & { total: number }>(
    `${sql}
SELECT h.product_id::text, h.variant_id::text, h.sub_variant_id::text, COUNT(*) OVER ()::int AS total
FROM hit h WHERE NOT h.listed
ORDER BY ${pickOrder('h')}
LIMIT $2 OFFSET $3`,
    [supplierId, MAX_KEYS, 0, words(q), ...params]
  )
  return { leaves: rows.map(asLeaf), more: Math.max(0, num(rows[0]?.total) - rows.length) }
}

/** Puts products on the supplier's list. One that was on it before comes back at its last price and terms;
 *  a new one has no price until it is bought. `known` counts the products found, `added` those that were not on it. */
export async function addProducts(client: PoolClient, supplierId: string, items: Leaf[]): Promise<{ known: number; added: number }> {
  const r = await client.query(
    `WITH ${LISTED},
want AS (
  SELECT DISTINCT f.product_id, f.variant_id, f.sub_variant_id
  FROM UNNEST($2::uuid[], $3::uuid[], $4::uuid[]) AS w(product_id, variant_id, sub_variant_id)
  JOIN (${leaves('p.id = ANY($2::uuid[])')}) f ON f.product_id = w.product_id AND f.sub_variant_id IS NOT DISTINCT FROM w.sub_variant_id
    AND (w.sub_variant_id IS NOT NULL OR f.variant_id IS NOT DISTINCT FROM w.variant_id)
),
fresh AS (
  SELECT w.* FROM want w WHERE NOT EXISTS (SELECT 1 FROM listed x WHERE ${sameLeafSql('x', 'w')})
),
-- Taken off, then bought again: the row that order wrote makes way for the one a person asked for.
ended AS (
  UPDATE product_suppliers ps SET is_active = FALSE, is_preferred = FALSE, updated_at = NOW()
  FROM fresh f WHERE ps.supplier_id = $1 AND ps.is_active = TRUE AND ${sameLeafSql('ps', 'f')}
),
added AS (
  INSERT INTO product_suppliers
    (product_id, variant_id, sub_variant_id, supplier_id, unit_cost, currency, gst_inclusive, moq, lead_time_days, notes,
     purchase_unit, purchase_unit_factor, supplier_sku, effective_date, source, list_price, discount_pct)
  SELECT f.product_id, f.variant_id, f.sub_variant_id, $1::uuid, COALESCE(h.unit_cost, 0), COALESCE(h.currency, public.store_currency()),
         COALESCE(h.gst_inclusive, FALSE), h.moq, h.lead_time_days, CASE WHEN h.notes NOT LIKE '${ORDER_NOTE}%' THEN h.notes END,
         h.purchase_unit, COALESCE(h.purchase_unit_factor, 1), h.supplier_sku, COALESCE(h.effective_date, CURRENT_DATE), 'manual',
         h.list_price, h.discount_pct
  FROM fresh f
  LEFT JOIN LATERAL (
    SELECT * FROM product_suppliers ps WHERE ps.supplier_id = $1 AND ${sameLeafSql('ps', 'f')}
    ORDER BY ps.effective_date DESC, ps.created_at DESC LIMIT 1) h ON TRUE
)
SELECT (SELECT COUNT(*)::int FROM want) AS known, (SELECT COUNT(*)::int FROM fresh) AS added`,
    [supplierId, items.map(i => i.product_id), items.map(i => i.variant_id), items.map(i => i.sub_variant_id)]
  )
  return { known: num(r.rows[0]?.known), added: num(r.rows[0]?.added) }
}

/** Takes these off the list, one by one as dropProduct does; `missing` were not on it. */
export async function dropProducts(client: PoolClient, supplierId: string, leaves: Leaf[]): Promise<{ removed: number; missing: number }> {
  let removed = 0
  for (const leaf of leaves) if (await dropProduct(client, supplierId, leaf)) removed++
  return { removed, missing: leaves.length - removed }
}

/** Takes a product off the supplier's list, where it stays off until a person adds it again. False: it wasn't on it. */
export async function dropProduct(client: PoolClient, supplierId: string, leaf: Leaf): Promise<boolean> {
  const link = await liveLink(client, supplierId, leaf)
  if (link) {
    await removeLink(client, link)
    return true
  }
  // Known from older orders alone: a closed link remembers that it was taken off.
  const r = await client.query(
    `WITH ${LISTED}
INSERT INTO product_suppliers
  (product_id, variant_id, sub_variant_id, supplier_id, unit_cost, currency, purchase_unit, purchase_unit_factor, supplier_sku,
   effective_date, is_active, removed_at)
SELECT l.product_id, l.variant_id, l.sub_variant_id, $1::uuid, l.unit_cost, l.currency, l.purchase_unit, l.purchase_unit_factor, l.supplier_sku,
       l.effective_date, FALSE, NOW()
FROM listed l
WHERE l.product_id = $2 AND l.variant_id IS NOT DISTINCT FROM $3::uuid AND l.sub_variant_id IS NOT DISTINCT FROM $4::uuid
RETURNING id`,
    [supplierId, leaf.product_id, leaf.variant_id, leaf.sub_variant_id]
  )
  return (r.rowCount ?? 0) > 0
}
