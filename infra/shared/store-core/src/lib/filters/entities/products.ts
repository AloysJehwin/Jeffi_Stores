import { allFilterValues, joinFilterValues, paramNamesOf, splitFilterValues, type Clauses, type FilterEntity, type FilterQuery } from '@jeffi/list-filters'
import { buildProductSearchClause } from '@/lib/catalog/search'
import { buildAttributeFilterClauses, getAttributeValues } from '@/lib/catalog/product-attribute-filters'
import { ADMIN_PRODUCT_FILTER_FIELDS, specKeyFromParam } from '@/lib/catalog/product-attribute-filters-shared'
import { PRODUCT_CHANNELS } from '@/lib/channels/product-channels'
import { listedSql } from '@/lib/channels/product-choice'
import { SELLABLE } from '@/lib/channels/product-state'
import { onChannelParam } from '../fields/channel-products'
import { EFFECTIVE_MRP_SQL, EFFECTIVE_PRICE_SQL } from '@/lib/queries/shared'
import { PRODUCT_QUICK_PARAMS } from '../fields/products'
import { PRODUCT_QTY_SQL } from './inventory'
import { localTime } from './shared'
import { changedBy, createdBy, lc, needs } from './columns'
import { PRICE_TAX_SQL } from '@/lib/tax/price-tax-sql'

/** What product `p` cost the shop, null where nobody typed one (0) or the store makes it; with options, the lowest typed cost of an active one.
 *  The list's column, its margin and the export read it alike. */
export const PRODUCT_COST_SQL = `CASE WHEN NOT p.made_by_us THEN COALESCE(CASE WHEN p.has_variants THEN (SELECT MIN(NULLIF(pv.cost_price, 0)) FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true AND NOT pv.made_by_us) END, NULLIF(p.cost_price, 0)) END`

// The price that cost belongs to: an option's cost, the lowest asked for an option at it (itself or a sub-option; 0 where
// none is on offer, so no margin); the product's own cost, the product's price.
const costPrice = (cost: string) => `COALESCE(CASE WHEN p.has_variants THEN (SELECT COALESCE(MIN(NULLIF(COALESCE(lcsv.price, lcv.price, p.base_price), 0)), 0)
    FROM product_variants lcv LEFT JOIN product_sub_variants lcsv ON lcsv.variant_id = lcv.id AND lcsv.is_active = true
    WHERE lcv.product_id = p.id AND lcv.is_active = true AND lcv.cost_price = ${cost} HAVING count(*) > 0) END, ${EFFECTIVE_PRICE_SQL})`

/** Margin on the price without tax, in percent; none without a cost, all of it on what the store makes itself. */
const PRODUCT_MARGIN_SQL = `(SELECT CASE WHEN p.made_by_us AND lcm.x > 0 THEN 100.0 WHEN lcm.x > 0 AND lcm.c > 0 THEN round(((lcm.x - lcm.c) / lcm.x * 100)::numeric, 1) END
  FROM (SELECT lcc.c, ${costPrice('lcc.c')} / (1 + ${PRICE_TAX_SQL} / 100.0) AS x FROM (SELECT ${PRODUCT_COST_SQL} AS c) lcc) lcm)`

// Products keep their own filter SQL (product-attribute-filters.ts); this adapter registers it so
// the product list gets the shared toolbar, saved views, export and overview scoping.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ON_CHANNEL = new Set(PRODUCT_CHANNELS.map(onChannelParam))
const PARAMS = new Set<string>([...PRODUCT_QUICK_PARAMS, ...ADMIN_PRODUCT_FILTER_FIELDS.flatMap(paramNamesOf), ...ON_CHANNEL])
const MAX_RAW = 4000
const VALUES_PAGE = 50

const STOCK: Record<string, string> = { low: 'Low Stock', out: 'Out of Stock' }
const uuids = (raw: string | undefined, param: string) => allFilterValues(param, splitFilterValues(raw).filter(v => UUID_RE.test(v)))
const stocks = (raw?: string) => splitFilterValues(raw, { commas: true }).filter(v => Object.hasOwn(STOCK, v))

/** Categories (each with its sub-categories), brands, status and stock: the product list's toolbar filters. Category,
 *  brand and stock take several values, pipe-joined; one value (an old link) reads the same. */
export function productQuickClauses(
  f: { category_id?: string; brand_id?: string; is_active?: string; stock?: string },
  startIdx: number
): Clauses {
  const conditions: string[] = []
  const params: unknown[] = []
  let i = startIdx
  const cats = uuids(f.category_id, 'category_id')
  if (cats.length) {
    conditions.push(`p.category_id IN (
      WITH RECURSIVE cat_tree AS (
        SELECT id FROM categories WHERE id = ANY($${i}::uuid[])
        UNION ALL
        SELECT c.id FROM categories c JOIN cat_tree ct ON c.parent_category_id = ct.id
      )
      SELECT id FROM cat_tree
    )`)
    params.push(cats)
    i++
  }
  const brands = uuids(f.brand_id, 'brand_id')
  if (brands.length) {
    conditions.push(`p.brand_id = ANY($${i++}::uuid[])`)
    params.push(brands)
  }
  if (f.is_active === 'true' || f.is_active === 'false') {
    conditions.push(`p.is_active = $${i++}`)
    params.push(f.is_active === 'true')
  }
  const stock = stocks(f.stock)
  if (stock.length) {
    conditions.push(`p.stock_status = ANY($${i++}::text[])`)
    params.push(stock.map(v => STOCK[v]))
  }
  return { conditions, params, nextIdx: i }
}

/** Listed on a sales channel, or not (as a digital product never is). */
export const onChannelConditions = (f: Record<string, unknown>): string[] =>
  PRODUCT_CHANNELS.flatMap(c => {
    const wanted = f[onChannelParam(c)]
    const on = `(${[...SELLABLE, listedSql(c)].join(' AND ')})`
    return wanted === 'true' ? on : wanted === 'false' ? `NOT ${on}` : []
  })

function normalize(params: URLSearchParams): FilterQuery {
  const q: FilterQuery = {}
  for (const [k, raw] of params) {
    if (q[k] || (!PARAMS.has(k) && !specKeyFromParam(k))) continue
    // Ids are read whole: 200 of them pass the raw cap of other values.
    let v = raw.trim().slice(0, MAX_RAW)
    if (k === 'category_id' || k === 'brand_id') v = joinFilterValues(uuids(raw, k))
    else if (k === 'stock') v = joinFilterValues(stocks(v))
    if (!v || (ON_CHANNEL.has(k) && v !== 'true' && v !== 'false')) continue
    q[k] = v
  }
  return q
}

function clauses(q: FilterQuery, startIdx: number): Clauses {
  const quick = productQuickClauses(q, startIdx)
  const attr = buildAttributeFilterClauses(q, quick.nextIdx)
  return {
    conditions: [...quick.conditions, ...attr.conditions, ...onChannelConditions(q)],
    params: [...quick.params, ...attr.params],
    nextIdx: attr.nextIdx,
  }
}

// Columns of the list query (its joins: categories c, brands b). No sort = the list's rank/featured order.
export const PRODUCT_SORTS: Record<string, string> = {
  name: 'p.name',
  sku: 'p.sku',
  price: EFFECTIVE_PRICE_SQL,
  stock: 'p.stock_status',
  created_at: 'p.created_at',
  category: 'c.name',
  brand: 'b.name',
  status: 'p.is_active',
}


export const PRODUCTS_ENTITY: FilterEntity = {
  key: 'products',
  scope: 'products:read',
  noun: 'Products',
  root: 'products',
  alias: 'p',
  columns: [
    lc('created', 'p.created_at', 'datetime', { label: 'created_at' }),
    lc('updated_at', 'p.updated_at', 'datetime'),
    createdBy(['products', 'product'], 'p.id'),
    changedBy(['products', 'product', 'inventory'], 'p.id'),
    // The supplier card takes inventory:read; an option's cost shows in the product form only.
    ...needs('inventory:read', lc('supplier', '(SELECT lcs.name FROM suppliers lcs WHERE lcs.id = p.supplier_id)')),
    ...needs('products:write', lc('cost', PRODUCT_COST_SQL, 'money'), lc('margin', PRODUCT_MARGIN_SQL, 'percent')),
    lc('tax_rate', PRICE_TAX_SQL, 'percent', { sort: false }),
  ],
  // Never-published create-drafts live only in the Drafts section.
  base: ['p.is_draft = false'],
  fields: [],
  sql: {},
  search: { build: (q, idx) => buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', idx, { variantSkusOf: 'p.id' }) },
  sorts: PRODUCT_SORTS,
  tiebreak: 'p.id DESC',
  custom: {
    normalize,
    clauses,
    values: async (field, { search = '', page = 1 }) => {
      const rows = await getAttributeValues(field, search, page)
      return rows ? { values: rows, hasMore: rows.length >= VALUES_PAGE } : null
    },
  },
  export: {
    columns: [
      { key: 'name', label: 'Name', sql: 'p.name' },
      { key: 'sku', label: 'SKU', sql: 'p.sku' },
      { key: 'category', label: 'Category', sql: '(SELECT c.name FROM categories c WHERE c.id = p.category_id)' },
      { key: 'brand', label: 'Brand', sql: '(SELECT b.name FROM brands b WHERE b.id = p.brand_id)' },
      { key: 'active', label: 'Active', sql: 'p.is_active' },
      { key: 'featured', label: 'Featured', sql: 'p.is_featured' },
      { key: 'variants', label: 'Has variants', sql: 'p.has_variants' },
      // A product with options is priced on them: the lowest active one, as the list shows it.
      { key: 'price', label: 'Price', sql: PRODUCT_SORTS.price },
      { key: 'mrp', label: 'MRP', sql: EFFECTIVE_MRP_SQL },
      { key: 'cost', label: 'Cost price', sql: PRODUCT_COST_SQL },
      { key: 'gst', label: 'GST %', sql: 'p.gst_percentage' },
      { key: 'hsn', label: 'HSN code', sql: 'p.hsn_code' },
      // With options, what stands on them: the product's own figure is only written when it is saved.
      { key: 'stock', label: 'Stock', sql: PRODUCT_QTY_SQL },
      { key: 'stock_status', label: 'Stock status', sql: 'p.stock_status' },
      { key: 'created', label: 'Added (IST)', sql: localTime('p.created_at') },
    ],
    keyset: ["COALESCE(p.created_at, '-infinity'::timestamptz)", 'p.id'],
  },
}
