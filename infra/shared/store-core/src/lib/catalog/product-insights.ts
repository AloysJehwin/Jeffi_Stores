import 'server-only'
import { zonedToday } from '@jeffi/i18n'
import { supplierCostSql } from '@jeffi/api-contracts/src/list-price'
import { madeByUsSql } from '@jeffi/api-contracts/src/made-by-us'
import { FREE_REPLACEMENT } from '@/lib/finance/money-back'
import { orderItemPiecesSql } from '@/lib/orders/unit-conversion'
import { INACTIVE_ORDER, inIst, num, numOrNull } from '@/lib/overviews/catalog'
import { queryMany, queryOne } from '@/lib/shared/db'
import { PRICE_TAX_SQL } from '@/lib/tax/price-tax-sql'
import type { Period } from '@/lib/overview/period'
import { linesOf, type PriceVersion, type VersionRow } from './price-versions-shared'
import {
  inPeriod,
  priceEffects,
  priceFigures,
  salesBars,
  stepsIn,
  sumProfit,
  sumSales,
  versionAt,
  type AfterSale,
  type ItemOption,
  type PriceBlock,
  type PriceStep,
  type SaleLine,
  type StockFigures,
  type VariantRow,
} from './product-insights-shared'

// What the analysis page of one product reads besides its sales (product-insights-sales.ts).

/** A sale as every product figure counts it: paid, not cancelled or sent back, and not sent again for nothing. */
export const PAID = `(o.payment_status = 'paid' AND o.status NOT IN ${INACTIVE_ORDER} AND NOT COALESCE(${FREE_REPLACEMENT('o')}, false))`

/** An option the product sells: a sub-variant, a variant without any, or the product itself. */
export interface Item extends ItemOption {
  /** The product's own name stands for it. */
  own: boolean
  variantId: string | null
  subVariantId: string | null
  active: boolean
  /** The store makes it itself: it has no buying price. */
  made?: boolean
  born: number
}

export async function productItems(productId: string): Promise<Item[]> {
  const rows = await queryMany<{ variant_id: string | null; sub_variant_id: string | null; variant_name: string | null; sub_variant_name: string | null; active: boolean; made: boolean; born: Date | string }>(
    `SELECT v.id AS variant_id, s.id AS sub_variant_id, v.variant_name, s.sub_variant_name,
            COALESCE(v.is_active, true) AND COALESCE(s.is_active, true) AS active, ${madeByUsSql({ v: 'v', sub: 's.id' })} AS made, COALESCE(s.created_at, v.created_at, p.created_at) AS born
       FROM products p
       LEFT JOIN product_variants v ON v.product_id = p.id AND p.has_variants
       LEFT JOIN product_sub_variants s ON s.variant_id = v.id
      WHERE p.id = $1
      ORDER BY v.created_at, v.variant_name, v.id, s.created_at, s.sub_variant_name`,
    [productId]
  )
  return rows.map(r => ({
    key: r.sub_variant_id ?? r.variant_id ?? 'product',
    name: [r.variant_name, r.sub_variant_name].filter(Boolean).join(' / '),
    own: !r.variant_id,
    variantId: r.variant_id,
    subVariantId: r.sub_variant_id,
    active: r.active,
    made: r.made,
    born: new Date(r.born).getTime(),
  }))
}

type Line = ReturnType<typeof linesOf>[number]

/** Every version of the product's selling prices; with `cost` its buying prices too, with `suppliers` the suppliers' ones. */
export async function priceLines(productId: string, see: { cost: boolean; suppliers: boolean }): Promise<Line[]> {
  const rows = await queryMany<any>(
    `SELECT COALESCE(x.sub_variant_id, x.variant_id)::text AS item, x.kind, x.scope, x.scope_name, x.currency, x.value, x.ex_tax, x.source,
            x.change_id::text AS change_id, x.recorded_at, COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), u.email, x.actor) AS by
       FROM (SELECT p.*, row_number() OVER (PARTITION BY p.variant_id, p.sub_variant_id, p.kind, p.scope ORDER BY p.recorded_at DESC) AS back
               FROM price_versions p WHERE p.product_id = $1 AND p.kind = ANY ($2::text[])) x
       LEFT JOIN admins a ON a.id = x.admin_id
       LEFT JOIN users u ON u.id = a.user_id
      WHERE x.back <= 200
      ORDER BY x.recorded_at, x.id`,
    [productId, ['selling', ...(see.cost ? ['cost'] : []), ...(see.cost && see.suppliers ? ['supplier_cost'] : [])]]
  )
  return linesOf(
    rows.map((r): VersionRow => ({
      item: r.item ?? 'product',
      kind: r.kind,
      scope: r.scope,
      scope_name: r.scope_name,
      currency: r.currency,
      value: numOrNull(r.value),
      ex_tax: numOrNull(r.ex_tax),
      by: r.by,
      source: r.source,
      change_id: r.change_id,
      at: new Date(r.recorded_at).toISOString(),
    }))
  )
}

// An option without a price of its own sells, and is bought, at the one above it.
const chain = (i: Item) => [i.subVariantId, i.variantId, 'product'].filter((k): k is string => !!k)
const lineFor = (lines: Line[], kind: Line['kind'], item: Item): PriceVersion[] => {
  const own = chain(item).flatMap(key => lines.find(l => l.kind === kind && l.item === key) ?? [])
  return (own.find(l => l.versions.at(-1)?.value != null) ?? own[0])?.versions ?? []
}

/** What the option was bought for over time, per piece without tax: its buying price, else the first of `suppliers` with a price.
 *  Nothing for one the store makes. */
function buyingSteps(lines: Line[], item: Item, suppliers: string[], currency: string, dayOf: (at: string) => string): PriceStep[] {
  if (item.made) return []
  const tries = [
    ...chain(item).map(key => lines.find(l => l.kind === 'cost' && l.item === key)),
    ...suppliers.flatMap(id => chain(item).map(key => lines.find(l => l.kind === 'supplier_cost' && l.item === key && l.scope === id && (l.currency ?? currency) === currency))),
  ].filter((l): l is Line => !!l)
  const times = [...new Set(tries.flatMap(l => l.versions.map(v => v.at)))].sort()
  return times.map(at => ({ day: dayOf(at), value: tries.reduce<number | null>((v, l) => v ?? versionAt(l.versions, Date.parse(at))?.value ?? null, null) }))
}

export interface PriceInput {
  items: Item[]
  lines: Line[]
  sales: SaleLine[]
  /** What the reader picked. */
  item?: string | null
  cur: Period
  prev: Period
  zone: string
  currency: string
  /** Preferred ones first. */
  suppliers: string[]
  money: boolean
  now?: number
}

/** One option's prices and what they did: the picked one, else the one that sold most in the period. */
export function priceBlock({ items, lines, sales, item: picked, cur, prev, zone, currency, suppliers, money, now = Date.now() }: PriceInput): PriceBlock | null {
  const dayOf = (at: string) => zonedToday(zone, new Date(at))
  const sold = new Map<string, number>()
  for (const l of sales) if (l.counts && inPeriod(cur)(l)) sold.set(l.item, (sold.get(l.item) ?? 0) + l.pieces)
  const offered = items.filter(i => (i.active || sold.has(i.key)) && lineFor(lines, 'selling', i).length)
  const best = [...offered].sort((a, b) => (sold.get(b.key) ?? 0) - (sold.get(a.key) ?? 0))[0]
  const item = offered.find(i => i.key === picked) ?? best
  if (!item) return null
  const versions = lineFor(lines, 'selling', item)
  const mine = sales.filter(l => l.item === item.key)
  const marks = versions.flatMap((v, i) => (i && inPeriod(cur)({ day: dayOf(v.at) }) ? [{ day: dayOf(v.at), from: versions[i - 1].value, to: v.value, change: v.change }] : []))
  return {
    items: offered.map(({ key, name }) => ({ key, name })),
    item: item.key,
    figures: priceFigures(versions, mine, { cur, prev, dayOf }),
    ...salesBars(cur, mine),
    line: stepsIn(cur, versions.map(v => ({ day: dayOf(v.at), value: v.value }))),
    marks,
    effects: priceEffects(versions, mine, { now, born: item.born, money }),
    margin: money
      ? {
          selling: stepsIn(cur, versions.map(v => ({ day: dayOf(v.at), value: v.exTax ?? v.value }))),
          buying: stepsIn(cur, buyingSteps(lines, item, suppliers, currency, dayOf)),
        }
      : null,
  }
}

/** The options by revenue. A line of an option that is gone stands under no name. */
export function variantRows(items: Item[], lines: Line[], sales: SaleLine[], cur: Period, money: boolean): VariantRow[] {
  const sold = sales.filter(inPeriod(cur))
  const total = sumSales(sold).revenue
  const groups = new Map<string, SaleLine[]>()
  for (const l of sold) groups.set(l.item, [...(groups.get(l.item) ?? []), l])
  return [...groups]
    .flatMap(([key, of]): VariantRow[] => {
      const s = sumSales(of)
      if (!s.orders) return []
      const item = items.find(i => i.key === key)
      return [
        {
          key,
          variantName: item?.name || null,
          orders: s.orders,
          quantity: s.units,
          revenue: s.revenue,
          share: total > 0 ? s.revenue / total : null,
          profit: money ? sumProfit(of).profit : null,
          priceNow: item ? (lineFor(lines, 'selling', item).at(-1)?.value ?? null) : null,
        },
      ]
    })
    .sort((a, b) => b.revenue - a.revenue)
}

/** What is on hand in every option, at its buying price, else its preferred supplier's; what the store makes, at its
 *  selling price without tax. Null for a download. */
export async function productStock(productId: string): Promise<Pick<StockFigures, 'onHand' | 'value' | 'uncosted'> | null> {
  const r = await queryOne<{ on_hand: string; value: string | null; uncosted: string }>(
    `WITH leaf AS (
       SELECT NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id, p.inventory_quantity AS qty,
              CASE WHEN p.made_by_us THEN p.base_price / (1 + ${PRICE_TAX_SQL} / 100.0) ELSE NULLIF(p.cost_price, 0) END AS cost,
              1 + COALESCE(p.gst_percentage, 0) / 100.0 AS g
         FROM products p WHERE p.id = $1 AND NOT COALESCE(p.has_variants, false) AND NOT COALESCE(p.is_digital, false)
       UNION ALL
       SELECT v.id, s.id, CASE WHEN s.id IS NULL THEN v.inventory_quantity ELSE s.inventory_quantity END,
              CASE WHEN ${madeByUsSql({ v: 'v', sub: 's.id' })} THEN COALESCE(s.price, v.price, p.base_price) / (1 + ${PRICE_TAX_SQL} / 100.0)
                   ELSE COALESCE(NULLIF(v.cost_price, 0), NULLIF(p.cost_price, 0)) END,
              1 + COALESCE(p.gst_percentage, 0) / 100.0
         FROM products p JOIN product_variants v ON v.product_id = p.id LEFT JOIN product_sub_variants s ON s.variant_id = v.id
        WHERE p.id = $1 AND p.has_variants AND NOT COALESCE(p.is_digital, false)
     ), priced AS (
       SELECT GREATEST(COALESCE(l.qty, 0), 0) AS qty, COALESCE(l.cost, (
                SELECT ${supplierCostSql('ps')} / CASE WHEN ps.gst_inclusive THEN l.g ELSE 1 END FROM product_suppliers ps
                 WHERE ps.product_id = $1 AND ps.is_active AND ps.removed_at IS NULL AND ps.unit_cost > 0
                   AND COALESCE(ps.currency, public.store_currency()) = public.store_currency()
                   AND (ps.sub_variant_id = l.sub_variant_id OR (ps.sub_variant_id IS NULL AND (ps.variant_id IS NULL OR ps.variant_id = l.variant_id)))
                 ORDER BY ps.is_preferred DESC NULLS LAST, (ps.sub_variant_id IS NOT NULL) DESC, (ps.variant_id IS NOT NULL) DESC, ps.effective_date DESC, ps.created_at DESC
                 LIMIT 1)) AS cost
         FROM leaf l
     )
     SELECT SUM(qty) AS on_hand, SUM(qty * cost) AS value, COALESCE(SUM(qty) FILTER (WHERE cost IS NULL), 0) AS uncosted FROM priced HAVING COUNT(*) > 0`,
    [productId]
  )
  if (!r) return null
  const onHand = num(r.on_hand)
  const uncosted = num(r.uncosted)
  return { onHand, value: onHand > 0 && uncosted >= onHand ? null : num(r.value), uncosted }
}

type Params = [product: string, from: string, to: string, before: string]
// The period, or the one before it.
const split = (col: string) => ({ cur: inIst(col, 2, 3), prev: `${col} >= ($4::date::timestamp AT TIME ZONE (SELECT public.store_tz())) AND ${col} < ($2::date::timestamp AT TIME ZONE (SELECT public.store_tz()))` })

export interface Visits {
  views: number
  uniqueViewers: number
  cartAdds: number
}

/** Views, people and rows in carts, of the period and of the one before; and the carts it lies in now. */
export async function productVisits(params: Params): Promise<{ cur: Visits; prev: Visits; activeCarts: number }> {
  const at = split('created_at')
  const r = await queryOne<Record<string, string>>(
    `SELECT v.*, c.* FROM (
       SELECT COUNT(*) FILTER (WHERE ${at.cur}) AS views, COUNT(*) FILTER (WHERE ${at.prev}) AS views_before,
              COUNT(DISTINCT COALESCE(user_id::text, session_id)) FILTER (WHERE ${at.cur}) AS people,
              COUNT(DISTINCT COALESCE(user_id::text, session_id)) FILTER (WHERE ${at.prev}) AS people_before
         FROM product_views WHERE product_id = $1 AND ${inIst('created_at', 4, 3)}) v,
      (SELECT COUNT(*) FILTER (WHERE ${at.cur}) AS carts, COUNT(*) FILTER (WHERE ${at.prev}) AS carts_before,
              COUNT(*) FILTER (WHERE NOT COALESCE(saved_for_later, false)) AS active
         FROM cart_items WHERE product_id = $1) c`,
    params
  )
  return {
    cur: { views: num(r?.views), uniqueViewers: num(r?.people), cartAdds: num(r?.carts) },
    prev: { views: num(r?.views_before), uniqueViewers: num(r?.people_before), cartAdds: num(r?.carts_before) },
    activeCarts: num(r?.active),
  }
}

export interface Buyers {
  people: number
  /** Had ordered in the shop before, whatever it was. */
  returning: number
}

/** Who bought it; a sale at the counter without a name, mail or phone is nobody's. */
export async function productBuyers(params: Params): Promise<{ cur: Buyers; prev: Buyers }> {
  const rows = await queryMany<{ cur: boolean; people: string; returning: string }>(
    `WITH buys AS (
       SELECT ${split('o.created_at').cur} AS cur, o.user_id, NULLIF(TRIM(o.customer_email), '') AS email, o.created_at,
              COALESCE(o.user_id::text, LOWER(NULLIF(TRIM(o.customer_email), '')), NULLIF(TRIM(o.customer_phone), '')) AS who
         FROM orders o
        WHERE ${PAID} AND ${inIst('o.created_at', 4, 3)} AND o.id IN (SELECT oi.order_id FROM order_items oi WHERE oi.product_id = $1)
     ), people AS (
       SELECT DISTINCT ON (cur, who) * FROM buys WHERE who IS NOT NULL ORDER BY cur, who, created_at
     )
     SELECT b.cur, COUNT(*) AS people, COUNT(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM orders p WHERE p.user_id = b.user_id AND p.created_at < b.created_at AND p.status NOT IN ('draft', 'cancelled'))
            OR (b.user_id IS NULL AND b.email IS NOT NULL AND EXISTS (
              SELECT 1 FROM orders p WHERE p.customer_email = b.email AND p.created_at < b.created_at AND p.status NOT IN ('draft', 'cancelled')))) AS returning
       FROM people b GROUP BY b.cur`,
    params
  )
  const of = (cur: boolean): Buyers => {
    const r = rows.find(r => r.cur === cur)
    return { people: num(r?.people), returning: num(r?.returning) }
  }
  return { cur: of(true), prev: of(false) }
}

/** What came back, of the pieces on the orders placed in the period; the ratings customers see; wish lists it is on. */
export async function productAfterSale(params: Params): Promise<AfterSale> {
  const o = split('o.created_at')
  const at = split('created_at')
  const r = await queryOne<Record<string, string | null>>(
    `SELECT b.*, r.*, w.* FROM (
       SELECT COALESCE(SUM(pieces) FILTER (WHERE cur), 0) AS sold, COALESCE(SUM(back) FILTER (WHERE cur), 0) AS returned,
              COALESCE(SUM(pieces) FILTER (WHERE NOT cur), 0) AS sold_before, COALESCE(SUM(back) FILTER (WHERE NOT cur), 0) AS returned_before
         FROM (SELECT ${o.cur} AS cur, ${orderItemPiecesSql('oi')} AS pieces,
                      ${orderItemPiecesSql('oi')} * CASE WHEN o.status = 'returned' OR q.whole THEN 1
                        ELSE LEAST(1, COALESCE(q.qty, 0) / NULLIF(oi.quantity, 0)) END AS back
                 FROM order_items oi JOIN orders o ON o.id = oi.order_id
                 LEFT JOIN LATERAL (
                   SELECT SUM(ri.quantity) FILTER (WHERE ri.order_item_id = oi.id) AS qty, bool_or(ri.id IS NULL) AS whole
                     FROM return_requests rr LEFT JOIN return_request_items ri ON ri.return_request_id = rr.id
                    WHERE rr.order_id = o.id AND rr.type = 'refund' AND rr.status <> 'rejected') q ON true
                WHERE oi.product_id = $1 AND ${inIst('o.created_at', 4, 3)} AND NOT COALESCE(${FREE_REPLACEMENT('o')}, false)
                  AND o.payment_status IN ('paid', 'refunded') AND o.status NOT IN ('draft', 'cancelled')) l) b,
      (SELECT AVG(rating) AS rating, COUNT(*) AS reviews, COUNT(*) FILTER (WHERE ${at.cur}) AS new_reviews, COUNT(*) FILTER (WHERE ${at.prev}) AS new_reviews_before
         FROM product_reviews WHERE product_id = $1 AND is_approved) r,
      (SELECT COUNT(*) AS wishlists, COUNT(*) FILTER (WHERE ${at.cur}) AS wished, COUNT(*) FILTER (WHERE ${at.prev}) AS wished_before
         FROM wishlist_items WHERE product_id = $1) w`,
    params
  )
  return {
    sold: num(r?.sold),
    returned: num(r?.returned),
    soldBefore: num(r?.sold_before),
    returnedBefore: num(r?.returned_before),
    rating: numOrNull(r?.rating),
    reviews: num(r?.reviews),
    newReviews: num(r?.new_reviews),
    newReviewsBefore: num(r?.new_reviews_before),
    wishlists: num(r?.wishlists),
    wishlisted: num(r?.wished),
    wishlistedBefore: num(r?.wished_before),
  }
}
