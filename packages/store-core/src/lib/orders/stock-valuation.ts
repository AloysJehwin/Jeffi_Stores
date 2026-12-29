import { queryMany, queryOne } from '@/lib/shared/db'
import { orderByClause, parseSort, type FilterScope } from '@jeffi/list-filters'
import { VAL_SORTS } from '@/lib/filters/entities/inventory'
import { buildProductSearchClause, buildProductSearchRank } from '@/lib/catalog/search'
import { round2 } from '@/lib/catalog/gst'
import { PRICE_TAX_SQL } from '@/lib/tax/price-tax-sql'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts/src/selling-units'

// The stock valuation list (Inventory → Valuation): one row per sellable leaf, paged by product. The page and the
// totals are separate requests, so the rows show without waiting for a pass over every SKU.

export interface ValuationFilters {
  search?: string
  categoryName?: string
  brandName?: string
  stockStatus?: string
  /** The valuation list's filters (on products p), from the filter registry. */
  scope?: FilterScope
}

export interface ValuationTotals {
  total: number
  totalValue: number
  totalValueInclGst: number
  inStockCount: number
}

// A product without variants, a variant without sub-variants, a sub-variant: what each leaf takes from where.
const LEGS = [
  {
    from: 'products p',
    where: 'p.has_variants = FALSE AND p.is_active = TRUE',
    sku: 'p.sku', qty: 'p.inventory_quantity', price: 'COALESCE(p.base_price, 0)', hasVariants: 'FALSE',
    variant: 'NULL::uuid', variantName: 'NULL::text', sub: 'NULL::uuid', subName: 'NULL::text', units: ['p.id', 'NULL', 'NULL'],
  },
  {
    from: 'product_variants pv JOIN products p ON p.id = pv.product_id',
    where: `p.is_active = TRUE AND pv.is_active = TRUE
        AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = TRUE)`,
    sku: 'pv.sku', qty: 'pv.inventory_quantity', price: 'COALESCE(pv.price, p.base_price, 0)', hasVariants: 'TRUE',
    variant: 'pv.id', variantName: 'pv.variant_name::text', sub: 'NULL::uuid', subName: 'NULL::text', units: ['p.id', 'pv.id', 'NULL'],
  },
  {
    from: 'product_sub_variants sv JOIN product_variants pv ON pv.id = sv.variant_id JOIN products p ON p.id = pv.product_id',
    where: 'p.is_active = TRUE AND pv.is_active = TRUE AND sv.is_active = TRUE',
    sku: 'sv.sku', qty: 'sv.inventory_quantity', price: 'COALESCE(sv.price, pv.price, p.base_price, 0)', hasVariants: 'TRUE',
    variant: 'pv.id', variantName: 'pv.variant_name::text', sub: 'sv.id', subName: 'sv.sub_variant_name::text', units: ['p.id', 'pv.id', 'sv.id'],
  },
]

const sellUnit = ([p, v, s]: string[]) => `LEFT JOIN LATERAL (
        SELECT pu.unit, pu.display_label, pu.dimension, pu.factor FROM product_units pu
        WHERE ${unitScopeSql('pu', p, v, s)} ORDER BY ${unitDefaultOrderSql('pu')} LIMIT 1
      ) su ON TRUE`

/**
 * The leaves as CTE `rows`. Lean (filters, sorts, totals) unless `page`: then only the products in $1 (uuid[]), with
 * their selling units and open batches. Units join the lean form only for a sort by unit.
 */
export function valuationRows(opts: { page?: boolean; units?: boolean } = {}): string {
  const { page = false, units = page } = opts
  const legs = LEGS.map(l => {
    const ex = `ROUND(${l.price} / (1 + ${PRICE_TAX_SQL} / 100), 2)`
    const cols = [
      `p.id, p.name, ${l.sku} AS row_sku`,
      `COALESCE(${l.qty}, 0) AS inventory_quantity, COALESCE(p.gst_percentage, 0) AS gst_percentage`,
      `${l.price} AS selling_price, ${ex} AS cost_price, COALESCE(${l.qty}, 0) * ${ex} AS stock_value`,
      `${l.variant} AS variant_id, ${l.variantName} AS variant_name, ${l.sub} AS sub_variant_id, ${l.subName} AS sub_variant_name`,
      'c.name AS category_name, b.name AS brand_name',
      page ? `p.sku, ${l.hasVariants} AS has_variants, p.category_id, p.perishable, p.serialized` : 'p.search_vector',
      units ? 'su.unit AS sell_unit, su.display_label AS sell_unit_label, su.dimension AS sell_unit_dimension, su.factor AS sell_unit_factor' : '',
      page ? 'bu.display_label AS base_unit_label, COALESCE(bq.qty, 0) AS batch_qty_total' : '',
    ].filter(Boolean)
    const joins = [
      'LEFT JOIN categories c ON c.id = p.category_id',
      'LEFT JOIN brands b ON b.id = p.brand_id',
      units ? sellUnit(l.units) : '',
      page
        ? `LEFT JOIN LATERAL (
        SELECT pu.display_label FROM product_units pu WHERE ${unitScopeSql('pu', ...(l.units as [string, string, string]))} AND pu.is_base = TRUE LIMIT 1
      ) bu ON TRUE
      LEFT JOIN open_batches bq ON bq.product_id = p.id AND bq.variant_id IS NOT DISTINCT FROM ${l.variant}
        AND bq.sub_variant_id IS NOT DISTINCT FROM ${l.sub}`
        : '',
    ].filter(Boolean)
    return `SELECT ${cols.join(',\n        ')}
      FROM ${l.from}
      ${joins.join('\n      ')}
      WHERE ${l.where}${page ? ' AND p.id = ANY($1::uuid[])' : ''}`
  })
  // The page's open batches in one pass (product_batches has an index on the leaf and the open quantity).
  const batches = page
    ? `open_batches AS (
      SELECT product_id, variant_id, sub_variant_id, SUM(quantity_remaining) AS qty FROM product_batches
      WHERE quantity_remaining > 0 AND product_id = ANY($1::uuid[]) GROUP BY 1, 2, 3
    ),
    `
    : ''
  return `WITH ${batches}rows AS (
      ${legs.join('\n      UNION ALL\n      ')}
    )
  `
}

/** The WHERE over `rows` for the filters, its parameters from $start on. */
export function valuationWhere(f: ValuationFilters, start = 1): { sql: string; params: unknown[]; next: number } {
  const clauses: string[] = []
  const params: unknown[] = []
  let i = start
  if (f.search) {
    const sc = buildProductSearchClause(f.search, 'rows.name', 'rows.row_sku', 'rows.search_vector', i)
    const nameIdx = sc.nextIdx
    clauses.push(`(${sc.clause} OR rows.variant_name ILIKE $${nameIdx} OR rows.sub_variant_name ILIKE $${nameIdx})`)
    params.push(...sc.params, `%${f.search.trim()}%`)
    i = nameIdx + 1
  }
  if (f.categoryName) {
    clauses.push(`rows.category_name = $${i++}`)
    params.push(f.categoryName)
  }
  if (f.brandName) {
    clauses.push(`rows.brand_name = $${i++}`)
    params.push(f.brandName)
  }
  if (f.stockStatus === 'in_stock') clauses.push('rows.inventory_quantity > 0')
  if (f.stockStatus === 'out_of_stock') clauses.push('rows.inventory_quantity <= 0')
  if (f.stockStatus === 'low_stock') clauses.push('rows.inventory_quantity > 0 AND rows.inventory_quantity <= 5')
  if (f.scope && !f.scope.empty) {
    const s = f.scope.inIds('rows.id', i)
    clauses.push(s.sql.replace(/^ AND /, ''))
    params.push(...s.params)
    i += s.params.length
  }
  return { sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params, next: i }
}

/** One page of products (all their leaves), in the list's order; `hasMore` from one row past the page. */
export async function getStockValuationPage(
  f: ValuationFilters & { limit?: number; offset?: number; sort?: string; dir?: string } = {}
): Promise<{ products: any[]; hasMore: boolean }> {
  const limit = Math.min(Math.max(1, f.limit || 50), 200)
  const offset = Math.max(0, f.offset || 0)
  const w = valuationWhere(f)
  const spec = parseSort(new URLSearchParams({ sort: f.sort ?? '', dir: f.dir ?? '' }), VAL_SORTS)
  // Searching without a chosen sort: the strongest name match first, as in the line-item picker.
  let i = w.next
  let rankParams: unknown[] = []
  let defaultSql = 'MIN(rows.name)'
  if (!spec && f.search) {
    const rk = buildProductSearchRank(f.search, 'rows.name', 'rows.search_vector', i, 'rows.row_sku')
    rankParams = rk.params
    defaultSql = `MIN(${rk.rank}) ASC, MIN(rows.name)`
    i = rk.nextIdx
  }
  const orderBy = orderByClause({ sorts: VAL_SORTS, defaultSql, tiebreak: 'MIN(rows.name), rows.id' }, spec)
  const ids = await queryMany<{ id: string }>(
    `${valuationRows({ units: f.sort === 'unit' })} SELECT rows.id FROM rows ${w.sql} GROUP BY rows.id ${orderBy} LIMIT $${i} OFFSET $${i + 1}`,
    [...w.params, ...rankParams, limit + 1, offset]
  )
  const idList = (ids || []).slice(0, limit).map(r => r.id)
  if (!idList.length) return { products: [], hasMore: false }
  const products = await queryMany<any>(
    `${valuationRows({ page: true })} SELECT rows.* FROM rows ORDER BY array_position($1::uuid[], rows.id), rows.variant_name, rows.sub_variant_name`,
    [idList]
  )
  return { products: products || [], hasMore: (ids || []).length > limit }
}

/** Count, values and in-stock count over every matching SKU, in one pass. */
export async function getStockValuationTotals(f: ValuationFilters = {}): Promise<ValuationTotals> {
  const w = valuationWhere(f)
  const row = await queryOne<{ total: number; total_value: string | null; total_value_incl: string | null; in_stock: number }>(
    `${valuationRows()} SELECT COUNT(DISTINCT rows.id)::int AS total,
        SUM(rows.stock_value)::text AS total_value,
        SUM(rows.inventory_quantity * rows.selling_price)::text AS total_value_incl,
        (COUNT(DISTINCT rows.id) FILTER (WHERE rows.inventory_quantity > 0))::int AS in_stock
       FROM rows ${w.sql}`,
    w.params
  )
  return {
    total: row?.total || 0,
    totalValue: round2(parseFloat(row?.total_value || '0') || 0),
    totalValueInclGst: round2(parseFloat(row?.total_value_incl || '0') || 0),
    inStockCount: row?.in_stock || 0,
  }
}

// The same totals asked again within half a minute (another page, a tab switched back) come from here, per store.
const TOTALS_TTL_MS = 30_000
const TOTALS_KEPT = 200
const kept = new Map<string, { at: number; totals: Promise<ValuationTotals> }>()

/** Totals for `key` (the list's filters as text), kept for 30 s per store; `fresh` works them out anew. A failed pass isn't kept. */
export async function cachedValuationTotals(
  key: string,
  f: ValuationFilters,
  { fresh = false, now = Date.now() }: { fresh?: boolean; now?: number } = {}
): Promise<ValuationTotals> {
  const k = `${(await resolveTenantId()) ?? ''}|${key}`
  const hit = kept.get(k)
  if (!fresh && hit && now - hit.at < TOTALS_TTL_MS) return hit.totals
  const totals = getStockValuationTotals(f)
  kept.delete(k)
  kept.set(k, { at: now, totals })
  if (kept.size > TOTALS_KEPT) kept.delete(kept.keys().next().value!)
  totals.catch(() => kept.get(k)?.totals === totals && kept.delete(k))
  return totals
}

/** After a stock change: the next totals are worked out afresh. */
export function forgetValuationTotals(): void {
  kept.clear()
}
