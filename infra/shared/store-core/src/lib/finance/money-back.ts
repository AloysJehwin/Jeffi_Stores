import { MARKETPLACE_SOURCES_SQL } from '@/lib/marketplace/sources'
import { CORRECTION } from '@/lib/orders/stock-note'
import { orderItemPiecesSql, saleItemPiecesSql } from '@/lib/orders/unit-conversion'
import { ownCostSql } from '@jeffi/api-contracts/src/made-by-us'

// What went back to the shopper on each order, and when, out of the payments' own entries: a gateway refund (Razorpay
// or PhonePe, in paise), each partial_refunds entry, an external_refund and the legacy variantChangeRefund (paise). A
// payment marked refunded with none of them counts as its amount, unless another payment of the order carries one: an
// external refund used to mark every payment refunded and write the amount only on those it drew from. A Razorpay payment
// marked refunded short of its amount gave the rest back then (the webhook did not book a dashboard refund that completed
// it), unless an external refund on the order says what went back; Stripe and PayPal close a payment refunded less a
// return charge. An order marked refunded whose payments say nothing counts as its total. Finance and the GST returns
// read refunds from here only.

const GW = (p: string) => `(CASE WHEN jsonb_typeof(${p}.gateway_response) = 'object' THEN ${p}.gateway_response
    WHEN jsonb_typeof(${p}.gateway_response) = 'string' AND (${p}.gateway_response #>> '{}') ~ '^\\s*\\{' THEN (${p}.gateway_response #>> '{}')::jsonb
    ELSE '{}'::jsonb END)`
const NUM = (x: string) => `(CASE WHEN jsonb_typeof(${x}) = 'number' THEN (${x} #>> '{}')::numeric
    WHEN (${x} #>> '{}') ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (${x} #>> '{}')::numeric END)`
const UNIX = (x: string) => `(CASE WHEN jsonb_typeof(${x}) = 'number' THEN to_timestamp((${x} #>> '{}')::double precision) END)`
const ISO = (x: string) => `(CASE WHEN (${x} #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN (${x} #>> '{}')::timestamptz END)`

// The refunds one payment's gateway_response `gr` records: amount, at (null when it names no time), purpose, ref (its id, if any).
const ENTRIES = (gr: string) => `
      SELECT ${NUM(`${gr}->'refund'->'amount'`)} / 100 AS amount, ${UNIX(`${gr}->'refund'->'created_at'`)} AS at,
             COALESCE(${gr}->'refund'->'notes'->>'purpose', 'refund') AS purpose, ${gr}->'refund'->>'id' AS ref
       WHERE jsonb_typeof(${gr}->'refund') = 'object'
      UNION ALL
      SELECT ${NUM("mb_x->'amount'")}, ${ISO("mb_x->'at'")}, COALESCE(mb_x->>'purpose', 'refund'), mb_x->>'id'
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${gr}->'partial_refunds') = 'array' THEN ${gr}->'partial_refunds' ELSE '[]'::jsonb END) mb_x
      UNION ALL
      SELECT ${NUM(`${gr}->'external_refund'->'amount'`)}, ${ISO(`${gr}->'external_refund'->'at'`)}, COALESCE(${gr}->'external_refund'->>'purpose', 'refund'), NULL
       WHERE jsonb_typeof(${gr}->'external_refund') = 'object'
      UNION ALL
      SELECT ${NUM(`${gr}->'variantChangeRefund'->'amount'`)} / 100, ${UNIX(`${gr}->'variantChangeRefund'->'created_at'`)}, 'variant_change', ${gr}->'variantChangeRefund'->>'id'
       WHERE jsonb_typeof(${gr}->'variantChangeRefund') = 'object'`

// An external refund on the payment `gr`: a whole one, or a part of one (its entry's id starts ext_).
const EXTERNAL = (gr: string) => `(jsonb_typeof(${gr}->'external_refund') IS NOT DISTINCT FROM 'object' OR EXISTS (SELECT 1
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${gr}->'partial_refunds') = 'array' THEN ${gr}->'partial_refunds' ELSE '[]'::jsonb END) mb_xe
     WHERE left(mb_xe->>'id', 4) = 'ext_'))`

const MAY_HOLD = (p: string) =>
  `(${p}.status = 'refunded' OR ${p}.gateway_response ?| ARRAY['refund', 'partial_refunds', 'external_refund', 'variantChangeRefund'] OR jsonb_typeof(${p}.gateway_response) = 'string')`

/** One row per refund: order_id, amount, at, purpose, payment_id and ref (both null where unknown). `orderId` keeps one order's (an SQL expression, may be correlated). */
export function moneyBack(orderId?: string): string {
  const one = (col: string) => (orderId ? ` AND ${col} = ${orderId}` : '')
  const hasEntry = (q: string) => `EXISTS (SELECT 1 FROM (${ENTRIES(GW(q))}) mb_e2 WHERE mb_e2.amount > 0)`
  return `
    SELECT mb_p.order_id, mb_e.amount, COALESCE(mb_e.at, mb_p.updated_at) AS at, mb_e.purpose, mb_p.id AS payment_id, mb_e.ref
      FROM payments mb_p
      CROSS JOIN LATERAL (SELECT ${GW('mb_p')} AS gr) mb_g
      CROSS JOIN LATERAL (${ENTRIES('mb_g.gr')}) mb_e
     WHERE mb_p.order_id IS NOT NULL AND mb_e.amount > 0 AND ${MAY_HOLD('mb_p')}${one('mb_p.order_id')}
    UNION ALL
    SELECT mb_p.order_id, mb_p.amount, mb_p.updated_at, 'refund', mb_p.id, NULL
      FROM payments mb_p
     WHERE mb_p.status = 'refunded' AND mb_p.amount > 0 AND mb_p.order_id IS NOT NULL${one('mb_p.order_id')}
       AND NOT EXISTS (SELECT 1 FROM payments mb_q WHERE mb_q.order_id = mb_p.order_id AND ${MAY_HOLD('mb_q')} AND ${hasEntry('mb_q')})
    UNION ALL
    SELECT mb_p.order_id, mb_p.amount - mb_t.got, mb_p.updated_at, 'refund', mb_p.id, NULL
      FROM payments mb_p
      CROSS JOIN LATERAL (SELECT ${GW('mb_p')} AS gr) mb_g
      CROSS JOIN LATERAL (SELECT COALESCE(SUM(mb_e.amount), 0) AS got FROM (${ENTRIES('mb_g.gr')}) mb_e WHERE mb_e.amount > 0) mb_t
     WHERE mb_p.status = 'refunded' AND mb_p.payment_gateway = 'razorpay' AND mb_p.amount > 0 AND mb_p.order_id IS NOT NULL${one('mb_p.order_id')}
       AND jsonb_typeof(mb_g.gr->'refund') IS DISTINCT FROM 'object' AND NOT ${EXTERNAL('mb_g.gr')} AND mb_t.got < mb_p.amount - 0.01
       AND EXISTS (SELECT 1 FROM payments mb_q WHERE mb_q.order_id = mb_p.order_id AND ${MAY_HOLD('mb_q')} AND ${hasEntry('mb_q')})
       AND NOT EXISTS (SELECT 1 FROM payments mb_q CROSS JOIN LATERAL (SELECT ${GW('mb_q')} AS gr) mb_qg
                        WHERE mb_q.order_id = mb_p.order_id AND mb_q.id <> mb_p.id AND ${EXTERNAL('mb_qg.gr')})
    UNION ALL
    SELECT mb_o.id, mb_o.total_amount, mb_o.updated_at, 'refund', NULL, NULL
      FROM orders mb_o
     WHERE mb_o.payment_status = 'refunded' AND mb_o.original_order_id IS NULL AND mb_o.total_amount > 0${one('mb_o.id')}
       AND NOT EXISTS (SELECT 1 FROM payments mb_q WHERE mb_q.order_id = mb_o.id AND (mb_q.status = 'refunded' OR (${MAY_HOLD('mb_q')} AND ${hasEntry('mb_q')})))`
}

/** Refunds that settle a change to the order (lines changed, a variant swapped): its total already went down by them. */
export const ORDER_CHANGE = `('order_adjustment', 'variant_change')`

/**
 * An order that counts as a sale: paid and live, or refunded in part or in full (each refund comes off on its own day,
 * so a full refund nets to nothing). Cancelled or returned and still paid waits for its refund (OWED) and counts once
 * the money went back. A replacement's refund is booked on the order it replaced.
 */
export const SOLD = (o = 'o') =>
  `(${o}.status <> 'draft' AND ((${o}.payment_status = 'paid' AND ${o}.status NOT IN ('cancelled', 'returned')) OR (${o}.payment_status = 'refunded' AND ${o}.original_order_id IS NULL)))`

/** The goods of an order nobody paid, sent out again for nothing: they cost the store, but no count of sales has them. */
export const FREE_REPLACEMENT = (o = 'o') => `(${o}.original_order_id IS NOT NULL AND ${o}.total_amount = 0)`

/** Cancelled or returned, paid (or cash on delivery collected) and not refunded yet; marketplaces refund their own. */
export const OWED = (o = 'o') =>
  `(${o}.status IN ('cancelled', 'returned') AND ${o}.payment_status IN ('paid', 'cod_collected') AND ${o}.source NOT IN ${MARKETPLACE_SOURCES_SQL})`

/** Refunds on the orders that count as sales: order_id, amount, at. Order changes are left out: the total carries them. */
export const SALES_REFUNDS = `
  SELECT mb.order_id, mb.amount, mb.at
    FROM (${moneyBack()}) mb JOIN orders mb_s ON mb_s.id = mb.order_id
   WHERE ${SOLD('mb_s')} AND mb.purpose NOT IN ${ORDER_CHANGE}`

/** What went back per order, order changes left out: order_id, back. */
export const REFUNDED_BACK = `SELECT mb.order_id, SUM(mb.amount) AS back FROM (${moneyBack()}) mb WHERE mb.purpose NOT IN ${ORDER_CHANGE} GROUP BY mb.order_id`

/** What went back on order `o` (correlated), order changes left out. */
export const refundedBackOf = (o: string) =>
  `(SELECT COALESCE(SUM(mb.amount), 0) FROM (${moneyBack(`${o}.id`)}) mb WHERE mb.purpose NOT IN ${ORDER_CHANGE})`

/** All of order `o`'s money went back, `back` being what went back on it. */
export const allBack = (o: string, back: string) => `(COALESCE(${back}, 0) > 0 AND COALESCE(${back}, 0) >= ${o}.total_amount - 0.01)`

/**
 * Stock row `t` is goods an order's customer sent back. Pieces a correction of the order took off its lines
 * (lib/orders/stock-correction.ts) are none: the lines hold that much less already.
 */
export const SENT_BACK = (t: string) => `(${t}.reference_type = 'order' AND ${t}.transaction_type = 'return' AND ${t}.notes IS DISTINCT FROM '${CORRECTION}')`

/**
 * The cost of sold orders' lines that went back to stock, on the day they came back: order_id, amount, at. A line's cost
 * times the share of what the order took from stock for it (as corrected since) that returned, by the order's stock
 * ledger; a line the ledger says nothing of keeps its cost, as before.
 */
export const RETURNED_COST = `
  SELECT r.reference_id AS order_id, r.created_at AS at, LEAST(r.quantity_change / s.sold, 1) * li.cost AS amount
    FROM inventory_transactions r
    JOIN orders mb_s ON mb_s.id = r.reference_id
    CROSS JOIN LATERAL (
      SELECT -SUM(t.quantity_change) AS sold FROM inventory_transactions t
       WHERE t.reference_type = 'order' AND t.reference_id = r.reference_id AND t.product_id = r.product_id
         AND (t.transaction_type = 'sale' OR (t.transaction_type = 'return' AND t.notes = '${CORRECTION}'))
         AND t.variant_id IS NOT DISTINCT FROM r.variant_id AND t.sub_variant_id IS NOT DISTINCT FROM r.sub_variant_id) s
    CROSS JOIN LATERAL (
      SELECT SUM(${orderItemPiecesSql()} * ${ownCostSql('COALESCE(pv.cost_price, p.cost_price, 0)', { sub: 'oi.sub_variant_id' })}) AS cost
        FROM order_items oi JOIN products p ON p.id = oi.product_id LEFT JOIN product_variants pv ON pv.id = oi.variant_id
       WHERE oi.order_id = r.reference_id AND oi.product_id = r.product_id
         AND oi.variant_id IS NOT DISTINCT FROM r.variant_id AND oi.sub_variant_id IS NOT DISTINCT FROM r.sub_variant_id) li
   WHERE ${SENT_BACK('r')} AND r.quantity_change > 0 AND s.sold > 0 AND ${SOLD('mb_s')}`

/**
 * What the goods of counter sale `id` cost the store: what each line kept when it was sold; a line from before, or one
 * whose product had no cost price then, its pieces at the product's cost price now, as an order's lines count. A counter
 * sale is taken back by cancelling it, which takes its cost off with its money.
 */
export const counterCost = (id: string) => `(
  SELECT COALESCE(SUM(${ownCostSql(`COALESCE(ci.cost_amount, ${saleItemPiecesSql()} * COALESCE(pv.cost_price, p.cost_price, 0))`, { sub: 'ci.sub_variant_id' })}), 0)
    FROM cash_sale_items ci LEFT JOIN products p ON p.id = ci.product_id LEFT JOIN product_variants pv ON pv.id = ci.variant_id
   WHERE ci.sale_id = ${id})`

/** Payment `ep` of a supplier's bill left the store: a payout that failed, came back or was cancelled did not. */
export const LIVE_PAYOUT = `COALESCE(ep.payout_status, '') NOT IN ('failed', 'reversed', 'cancelled')`
