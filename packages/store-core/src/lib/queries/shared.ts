import { orderByClause, parseSort, type FilterEntity } from '@jeffi/list-filters'
import { unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts/src/selling-units'
import { queryOne, queryMany, queryCount } from '@/lib/shared/db'

export { queryOne, queryMany, queryCount }

/** `ORDER BY …` for a list's `sort` / `dir` options against the entity's whitelist; `defaultSql` overrides the entity's. */
export function entityOrderBy(entity: FilterEntity, sort?: string, dir?: string, defaultSql?: string) {
  const sorts = entity.sorts ?? {}
  const spec = parseSort(new URLSearchParams({ sort: sort ?? '', dir: dir ?? '' }), sorts)
  return orderByClause({ sorts, defaultSql: defaultSql ?? entity.defaultSql ?? `${entity.alias}.id DESC`, tiebreak: entity.tiebreak }, spec)
}

/** A business buyer's order `o`: a tax ID or business discount on it, or a business account's, whose order may carry neither. */
export const BUSINESS_ORDER_SQL = `(COALESCE(o.buyer_gstin, '') <> '' OR COALESCE(o.business_discount_amount, 0) > 0
  OR EXISTS (SELECT 1 FROM users bu WHERE bu.id = o.user_id AND bu.user_type = 'business'))`

export type AnalyticsRange = 'today' | '7d' | '30d' | '90d' | 'month' | 'year'
export type RevenuePeriod = '3m' | '6m' | '12m' | 'ytd' | 'all'

/** Units of product `p` on orders that count: a draft invoice or a cancelled order sold nothing. */
export const UNITS_SOLD_SQL = `COALESCE((SELECT SUM(oi.quantity) FROM order_items oi JOIN orders so ON so.id = oi.order_id
    WHERE oi.product_id = p.id AND COALESCE(so.status, '') NOT IN ('draft', 'cancelled')), 0)`

const SIZES = `ARRAY['XXXS','XXS','XS','S','M','L','XL','XXL','2XL','XXXL','3XL','4XL','5XL']`
/** Options `pv` as entered; options saved together before that was kept go cheapest first, then by size and name. */
export const OPTION_ORDER_SQL = `pv.created_at, pv.price, array_position(${SIZES}, upper(btrim(pv.variant_name))), pv.variant_name`
/** Sub-options `sv` the same way. */
export const SUB_OPTION_ORDER_SQL = `sv.created_at, sv.price, array_position(${SIZES}, upper(btrim(sv.sub_variant_name))), sv.sub_variant_name`

export const VARIANT_STOCK_TOTAL_SQL = `
  COALESCE((SELECT COUNT(*) FROM product_variants pv
    WHERE pv.product_id = p.id AND pv.is_active = true
    AND (
      (EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true)
       AND EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true AND sv.stock_status != 'Out of Stock'))
      OR
      (NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true)
       AND pv.stock_status != 'Out of Stock')
    )
  ), 0)
`

export const VARIANT_INVENTORY_TOTAL_SQL = `
  COALESCE((SELECT SUM(
    CASE
      WHEN EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true)
      THEN COALESCE((SELECT SUM(sv.inventory_quantity) FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true), 0)
      ELSE pv.inventory_quantity
    END
  ) FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true), 0)
`

export const VARIANT_MIN_PRICE_SQL = `
  (SELECT MIN(price) FROM (
    SELECT pv.price
    FROM product_variants pv
    WHERE pv.product_id = p.id AND pv.is_active = true AND pv.price IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true)
    UNION ALL
    SELECT sv.price
    FROM product_sub_variants sv
    JOIN product_variants pv ON pv.id = sv.variant_id
    WHERE pv.product_id = p.id AND pv.is_active = true AND sv.is_active = true AND sv.price IS NOT NULL
  ) AS combined_prices)
`

export const VARIANT_MIN_PRICE_INCL_GST_SQL = `
  (SELECT MIN(price) FROM (
    SELECT pv.price
    FROM product_variants pv
    WHERE pv.product_id = p.id AND pv.is_active = true AND pv.price IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true)
    UNION ALL
    SELECT sv.price
    FROM product_sub_variants sv
    JOIN product_variants pv ON pv.id = sv.variant_id
    WHERE pv.product_id = p.id AND pv.is_active = true AND sv.is_active = true AND sv.price IS NOT NULL
  ) AS combined_prices)
`

// Ex-GST variant of the min-price SQL: prefer the stored ex-GST column, fall
// back to the inclusive price when it is NULL/0. Used by listing pages when the
// GST feature flag is OFF so displayed prices match what checkout will charge.
export const VARIANT_MIN_PRICE_EX_GST_SQL = `
  (SELECT MIN(price) FROM (
    SELECT COALESCE(NULLIF(pv.price_ex_gst, 0), pv.price) AS price
    FROM product_variants pv
    WHERE pv.product_id = p.id AND pv.is_active = true AND pv.price IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true)
    UNION ALL
    SELECT COALESCE(NULLIF(sv.price_ex_gst, 0), sv.price) AS price
    FROM product_sub_variants sv
    JOIN product_variants pv ON pv.id = sv.variant_id
    WHERE pv.product_id = p.id AND pv.is_active = true AND sv.is_active = true AND sv.price IS NOT NULL
  ) AS combined_prices)
`

export const VARIANT_MIN_MRP_SQL = `
  (SELECT MIN(mrp) FROM (
    SELECT pv.mrp
    FROM product_variants pv
    WHERE pv.product_id = p.id AND pv.is_active = true AND pv.mrp IS NOT NULL AND pv.mrp > 0
      AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true)
    UNION ALL
    SELECT sv.mrp
    FROM product_sub_variants sv
    JOIN product_variants pv ON pv.id = sv.variant_id
    WHERE pv.product_id = p.id AND pv.is_active = true AND sv.is_active = true AND sv.mrp IS NOT NULL AND sv.mrp > 0
  ) AS combined_mrps)
`

// Prior price (rule 4(13)) of the card's shown price; product_prior_price() is in admin-service/database/functions.sql.
export const PRIOR_PRICE_SQL = `public.product_prior_price(p.id, NULL, NULL)`

// What of product `p` can be bought: each option on sale, else the product itself, with the pack it is sold by where no unit
// in force holds one piece. Read only for products that have a unit of another size, so the others cost one index look.
const boughtSql = (gstEnabled: boolean, what: string) => `
  CASE WHEN EXISTS (SELECT 1 FROM product_units hp WHERE hp.product_id = p.id AND hp.factor <> 1) THEN (
    SELECT ${what} FROM (
      SELECT NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id, p.base_price AS price, p.price_ex_gst, p.mrp WHERE p.has_variants IS NOT TRUE
      UNION ALL
      SELECT pv.id, NULL, pv.price, pv.price_ex_gst, pv.mrp FROM product_variants pv
       WHERE p.has_variants AND pv.product_id = p.id AND pv.is_active = true
         AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true)
      UNION ALL
      SELECT pv.id, sv.id, sv.price, sv.price_ex_gst, sv.mrp FROM product_variants pv JOIN product_sub_variants sv ON sv.variant_id = pv.id
       WHERE p.has_variants AND pv.product_id = p.id AND pv.is_active = true AND sv.is_active = true
    ) x
    CROSS JOIN LATERAL (SELECT ${gstEnabled ? 'x.price' : 'COALESCE(NULLIF(x.price_ex_gst, 0), x.price)'} AS price) one
    LEFT JOIN LATERAL (
      SELECT s.* FROM (
        SELECT pu.*, bool_or(pu.factor = 1) OVER () AS by_piece, row_number() OVER (ORDER BY ${unitDefaultOrderSql('pu')}) AS place
          FROM product_units pu WHERE ${unitScopeSql('pu', 'p.id', 'x.variant_id', 'x.sub_variant_id')}
      ) s WHERE s.place = 1 AND NOT s.by_piece
    ) u ON true
    WHERE x.price > 0
    ORDER BY one.price * COALESCE(u.factor, 1), u.factor NULLS FIRST LIMIT 1) END`

/**
 * The cheapest thing of product `p` that can be bought, for a list's `sold_as` column (asSold puts it on the row): null for a
 * product with no unit of another size. Its `pack` is null where one piece can be bought.
 */
export const soldAsSql = (gstEnabled: boolean) => `(${boughtSql(
  gstEnabled,
  `json_build_object('price', x.price, 'price_ex_gst', x.price_ex_gst, 'mrp', x.mrp, 'shown', one.price,
      'prior_price', public.product_prior_price(p.id, x.variant_id, x.sub_variant_id),
      'pack', CASE WHEN u.id IS NOT NULL THEN json_build_object('unit', u.unit, 'display_label', u.display_label, 'dimension', u.dimension,
        'factor', u.factor, 'min_qty', u.min_qty, 'qty_step', u.qty_step) END)`
)})`

export const EFFECTIVE_STOCK_SQL = `
  CASE
    WHEN p.has_variants = true THEN ${VARIANT_INVENTORY_TOTAL_SQL}
    ELSE COALESCE(p.inventory_quantity, 0)
  END
`

// Availability as the storefront shows it: stock_status, never inventory_quantity (often left at 0).
export const PRODUCT_IN_STOCK_SQL = `
  (CASE
    WHEN p.has_variants = true THEN ${VARIANT_STOCK_TOTAL_SQL} > 0
    ELSE p.stock_status IS DISTINCT FROM 'Out of Stock'
  END)
`

export const EFFECTIVE_PRICE_SQL = `COALESCE(NULLIF(${VARIANT_MIN_PRICE_SQL}, 0), p.base_price, 0)`
