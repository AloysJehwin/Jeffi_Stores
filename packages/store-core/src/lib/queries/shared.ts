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

// Every option `pv` with its active sub-options `sv`, and a value of what is sold there: the sub-option's where it has any.
const OPTIONS = `product_variants pv LEFT JOIN product_sub_variants sv ON sv.variant_id = pv.id AND sv.is_active = true`
const sold = (value: (row: string) => string) => `CASE WHEN sv.id IS NULL THEN ${value('pv')} ELSE ${value('sv')} END`
const PRICE = sold(o => `${o}.price`)
const PRICE_EX_GST = sold(o => `CASE WHEN ${o}.price IS NOT NULL THEN COALESCE(NULLIF(${o}.price_ex_gst, 0), ${o}.price) END`)
const MRP = sold(o => `CASE WHEN ${o}.mrp > 0 THEN ${o}.mrp END`)

// The lowest of it over product `p`'s active options, null when none has it.
const lowestOf = (value: string) => `
  (SELECT MIN(${value}) FROM ${OPTIONS} WHERE pv.product_id = p.id AND pv.is_active = true)
`

export const VARIANT_MIN_PRICE_SQL = lowestOf(PRICE)

export const VARIANT_MIN_PRICE_INCL_GST_SQL = VARIANT_MIN_PRICE_SQL

// Ex-GST variant of the min-price SQL: prefer the stored ex-GST column, fall
// back to the inclusive price when it is NULL/0. Used by listing pages when the
// GST feature flag is OFF so displayed prices match what checkout will charge.
export const VARIANT_MIN_PRICE_EX_GST_SQL = lowestOf(PRICE_EX_GST)

export const VARIANT_MIN_MRP_SQL = lowestOf(MRP)

// Prior price (rule 4(13)) of the card's shown price; product_prior_price() is in admin-service/database/functions.sql.
export const PRIOR_PRICE_SQL = `public.product_prior_price(p.id, NULL, NULL)`

// The default unit (unitDefaultOrderSql) of product `p`, of an option or of a sub-option of it isn't one piece: a pack of it is
// what the shop sells. One that no piece comes before in its set is enough to know.
const PACKS_ONLY_SQL = `EXISTS (SELECT 1 FROM product_units hp WHERE hp.product_id = p.id AND hp.factor <> 1 AND NOT EXISTS (
    SELECT 1 FROM product_units h1 WHERE h1.product_id = hp.product_id AND h1.factor = 1 AND (NOT h1.is_base, h1.factor) < (NOT hp.is_base, hp.factor)
      AND COALESCE(h1.sub_variant_id, h1.variant_id, h1.product_id) = COALESCE(hp.sub_variant_id, hp.variant_id, hp.product_id)))`

// The cheapest thing of product `p` that is sold: each option on sale (`x`), else the product itself, with the pack it is
// sold by (`u`) where the default unit in force isn't one piece.
const cheapestSql = (gstEnabled: boolean, what: string) => `(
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
        SELECT pu.*, row_number() OVER (ORDER BY ${unitDefaultOrderSql('pu')}) AS place
          FROM product_units pu WHERE ${unitScopeSql('pu', 'p.id', 'x.variant_id', 'x.sub_variant_id')}
      ) s WHERE s.place = 1 AND s.factor <> 1
    ) u ON true
    WHERE x.price > 0
    ORDER BY one.price * COALESCE(u.factor, 1), u.factor NULLS FIRST LIMIT 1)`
// The same only for products that have such packs, so the others cost one index look.
const boughtSql = (gstEnabled: boolean, what: string) => `
  CASE WHEN ${PACKS_ONLY_SQL} THEN ${cheapestSql(gstEnabled, what)} END`

/**
 * The cheapest thing of product `p` that is sold, for a list's `sold_as` column (asSold puts it on the row): null for a
 * product sold by the piece throughout. Its `pack` is null where the shop sells it by the piece.
 */
export const soldAsSql = (gstEnabled: boolean) => `(${boughtSql(
  gstEnabled,
  `json_build_object('price', x.price, 'price_ex_gst', x.price_ex_gst, 'mrp', x.mrp, 'shown', one.price,
      'prior_price', public.product_prior_price(p.id, x.variant_id, x.sub_variant_id),
      'pack', CASE WHEN u.id IS NOT NULL THEN json_build_object('unit', u.unit, 'display_label', u.display_label, 'dimension', u.dimension,
        'factor', u.factor, 'min_qty', u.min_qty, 'qty_step', u.qty_step) END)`
)})`

// What the card of product `p` goes by (productCardProps after asSold): the price and MRP of one piece on the store's basis, and
// how many pieces are sold as one. Lists compare it across the shop, so products with options or packs are worked out together,
// once per query, as a map by product: with a subquery for each, Postgres takes the query for so expensive that it compiles it first (JIT).
const shownSql = (gstEnabled: boolean, expr: (price: string, mrp: string, pieces: string) => string) => {
  const own = (row: string) => (gstEnabled ? `${row}.base_price` : `COALESCE(NULLIF(${row}.price_ex_gst, 0), ${row}.base_price)`)
  const mrp = (row: string, value: string) => (gstEnabled ? value : `round(${value} / (1 + COALESCE(${row}.gst_percentage, 0) / 100.0), 2)`)
  return `COALESCE(((
    WITH sets AS (
      SELECT COALESCE(pu.sub_variant_id, pu.variant_id, pu.product_id) AS scope, (array_agg(pu.product_id))[1] AS product_id,
             NULLIF((array_agg(pu.factor ORDER BY ${unitDefaultOrderSql('pu')}))[1], 1) AS pieces
        FROM product_units pu GROUP BY 1
    ), goods AS (
      SELECT pv.product_id, ${gstEnabled ? PRICE : PRICE_EX_GST} AS price, ${PRICE} > 0 AS priced, ${MRP} AS mrp,
             CASE WHEN us.scope IS NOT NULL THEN us.pieces WHEN uv.scope IS NOT NULL THEN uv.pieces ELSE up.pieces END AS pieces
        FROM products s JOIN ${OPTIONS} ON pv.product_id = s.id
        LEFT JOIN sets us ON us.scope = sv.id
        LEFT JOIN sets uv ON uv.scope = pv.id
        LEFT JOIN sets up ON up.scope = pv.product_id
       WHERE s.has_variants = true AND pv.is_active = true
      UNION ALL
      SELECT s.id, ${own('s')}, s.base_price > 0, s.mrp, up.pieces
        FROM products s JOIN sets up ON up.scope = s.id
       WHERE s.has_variants IS NOT TRUE AND up.pieces IS NOT NULL
    )
    SELECT jsonb_object_agg(q.id, ${expr(
      `COALESCE(pack.price, NULLIF(o.price, 0), ${own('q')})`,
      mrp('q', 'CASE WHEN pack.price IS NULL THEN COALESCE(NULLIF(q.mrp, 0), o.mrp) ELSE pack.mrp END'),
      'COALESCE(pack.pieces, 1)'
    )})
      FROM products q
      JOIN (SELECT product_id, MIN(price) AS price, MIN(mrp) AS mrp FROM goods GROUP BY 1) o ON o.product_id = q.id
      LEFT JOIN (
        SELECT DISTINCT ON (product_id) * FROM goods WHERE priced AND product_id IN (SELECT product_id FROM sets WHERE pieces IS NOT NULL)
         ORDER BY product_id, price * COALESCE(pieces, 1), pieces NULLS FIRST
      ) pack ON pack.product_id = q.id AND (pack.pieces IS NOT NULL OR pack.price <> o.price)
  ) ->> p.id::text)::numeric, ${expr(own('p'), mrp('p', 'NULLIF(p.mrp, 0)'), '1')})`
}

/** The price a card says for product `p`: its lowest option's, a pack's where the shop sells packs. The shop sorts, filters and compares by it. */
export const shownPriceSql = (gstEnabled: boolean) => shownSql(gstEnabled, (price, _mrp, pieces) => `${price} * ${pieces}`)

/** That price is no less than `from` and no more than `to` (placeholders; null: no limit), with one look at it for both. */
export const shownWithinSql = (gstEnabled: boolean, from: string | null, to: string | null) => {
  const price = shownPriceSql(gstEnabled)
  if (from && to) return `abs(2 * ${price} - (${from}::numeric + ${to}::numeric)) <= ${to}::numeric - ${from}::numeric`
  return from ? `${price} >= ${from}::numeric` : to ? `${price} <= ${to}::numeric` : 'true'
}

/** What product `p` costs less than its MRP, 0 without one; both with GST. */
export const SHOWN_SAVING_SQL = shownSql(true, (price, mrp, pieces) => `GREATEST(${mrp} - ${price}, 0) * ${pieces}`)

/** The same as a share of the MRP, the "% off" of a card. */
export const shownOffSql = (gstEnabled: boolean) => shownSql(gstEnabled, (price, mrp) => `GREATEST(1 - ${price} / NULLIF(${mrp}, 0), 0)`)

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

/** One piece's price on staff pages, in mails and posts: the lowest option's where `p` has options, its own otherwise. */
export const EFFECTIVE_PRICE_SQL = `COALESCE(CASE WHEN p.has_variants THEN NULLIF(${VARIANT_MIN_PRICE_SQL}, 0) END, p.base_price, 0)`
/** What the shop asks for product `p`, for a mail or a post: that price, or a whole pack's where the shop sells packs. With GST. */
export const SOLD_PRICE_SQL = `COALESCE((${boughtSql(true, 'x.price * COALESCE(u.factor, 1)')}), ${EFFECTIVE_PRICE_SQL})`
/** The name of that pack, null where the shop sells it by the piece. */
export const SOLD_PACK_SQL = `(${boughtSql(true, "COALESCE(NULLIF(u.display_label, ''), u.unit)")})`
/** Its lowest price of the last 30 days (rule 4(13)), null while none is recorded; a draft is recorded at 0. */
export const SOLD_PRIOR_PRICE_SQL = `NULLIF(COALESCE(
  (${boughtSql(true, "(public.product_prior_price(p.id, x.variant_id, x.sub_variant_id) ->> 'price')::numeric * COALESCE(u.factor, 1)")}),
  (${PRIOR_PRICE_SQL} ->> 'price')::numeric), 0)`

// What option `x` cost when the snapshot `wi` was taken: its last price recorded up to then, else the first after it.
const atSnapshotSql = (subOption: string) => `(SELECT h.price FROM product_price_history h
      WHERE h.product_id = p.id AND h.variant_id = x.variant_id AND h.sub_variant_id ${subOption} AND wi.snapshot_taken_at IS NOT NULL
      ORDER BY h.recorded_at <= wi.snapshot_taken_at DESC, abs(EXTRACT(EPOCH FROM h.recorded_at - wi.snapshot_taken_at)) LIMIT 1)`
/**
 * What SOLD_PRICE_SQL would have said when the snapshot `wi` of a saved product was taken. The snapshot keeps the product's own
 * price, which says nothing of its options: for them it is the lowest of what today's options cost then, by the price history,
 * so that a cheaper option added since is no price drop.
 */
export const SAVED_PRICE_SQL = `(CASE WHEN p.has_variants THEN ${cheapestSql(
  true,
  `MIN(CASE WHEN x.sub_variant_id IS NULL THEN ${atSnapshotSql('IS NULL')}
      ELSE ${atSnapshotSql('= x.sub_variant_id')} END * COALESCE(u.factor, 1)) OVER ()`
)}
  ELSE wi.snapshot_price * COALESCE((${boughtSql(true, 'u.factor')}), 1) END)`
/** The MRP beside it: `p`'s own, else the lowest among its options, null without one. */
export const EFFECTIVE_MRP_SQL = `COALESCE(NULLIF(p.mrp, 0), CASE WHEN p.has_variants THEN ${VARIANT_MIN_MRP_SQL} END)`
/** Whether the options of `p` cost differently, so that its price reads "From …". */
export const PRICE_VARIES_SQL = `(p.has_variants AND COALESCE(
  (SELECT MIN(${PRICE}) < MAX(${PRICE}) FROM ${OPTIONS} WHERE pv.product_id = p.id AND pv.is_active = true), false))`
