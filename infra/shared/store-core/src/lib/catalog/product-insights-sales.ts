import 'server-only'
import { FREE_REPLACEMENT, SENT_BACK, SOLD, refundedBackOf } from '@/lib/finance/money-back'
import { LINE_BUSINESS_PCT, lineDiscounts } from '@/lib/orders/discount-share'
import { orderProfit, type LedgerRow, type ProfitLineRow, type ProfitOrder, type SupplierRow, type TraceRow } from '@/lib/orders/profit'
import { CORRECTION } from '@/lib/orders/stock-note'
import { orderItemPiecesSql } from '@/lib/orders/unit-conversion'
import { inIst, istDay } from '@/lib/overviews/catalog'
import { queryMany } from '@/lib/shared/db'
import { supplierCostSql } from '@jeffi/api-contracts/src/list-price'
import { madeByUsSql } from '@jeffi/api-contracts/src/made-by-us'
import { EFFECT_DAYS, PRICE_HISTORY_DAYS, type SaleLine } from './product-insights-shared'

// The order lines of one product with what each brought and earned. The profit is orderProfit's, order by order; the
// queries are those of orders/profit-queries.ts for many orders and one product (a test holds the two together).
// Params everywhere: $1 product, $2 first and $3 last day of the period, $4 first day of the one before.

/** From the period before to today, and the days around each price change of the last year. */
const WANTED = `(${inIst('o.created_at', 4, 3)} OR EXISTS (
    SELECT 1 FROM price_versions v
     WHERE v.product_id = oi.product_id AND v.kind = 'selling' AND v.recorded_at >= now() - interval '${PRICE_HISTORY_DAYS} days'
       AND (v.variant_id IS NULL OR v.variant_id = oi.variant_id) AND (v.sub_variant_id IS NULL OR v.sub_variant_id = oi.sub_variant_id)
       AND o.created_at >= v.recorded_at - interval '${EFFECT_DAYS} days' AND o.created_at < v.recorded_at + interval '${EFFECT_DAYS} days'))`
// $2 is only there so that every query takes the same four.
const ORDERS_CTE = `ord AS (
  SELECT DISTINCT oi.order_id AS id FROM order_items oi JOIN orders o ON o.id = oi.order_id
   WHERE oi.product_id = $1 AND $2::date IS NOT NULL AND ${SOLD('o')} AND ${WANTED})`

const ORDERS = `
  WITH ${ORDERS_CTE}
  SELECT o.id, o.created_at, to_char(${istDay('o.created_at')}, 'YYYY-MM-DD') AS day,
         (o.payment_status = 'paid' AND NOT COALESCE(${FREE_REPLACEMENT('o')}, false)) AS counts,
         o.currency, o.discount_amount, o.business_discount_amount
    FROM ord JOIN orders o ON o.id = ord.id
   ORDER BY o.created_at, o.id`

const MONEY = `
  WITH ${ORDERS_CTE}
  SELECT o.id, o.status, o.payment_status, o.currency, public.store_currency() AS store_currency, o.total_amount, o.tax_amount,
         o.discount_amount, o.business_discount_amount, o.shipping_amount, o.cod_fee_amount, o.prices_include_tax,
         (o.tax_lines IS NOT NULL OR o.export_type IS NOT NULL) AS tax_on_delivery, true AS sold,
         COALESCE(${FREE_REPLACEMENT('o')}, false) AS replacement,
         (o.payment_status = 'paid' OR EXISTS (SELECT 1 FROM inventory_transactions t
           WHERE t.reference_type = 'order' AND t.reference_id = o.id AND t.transaction_type = 'sale')) AS costed,
         ${refundedBackOf('o')} AS refunded
    FROM ord JOIN orders o ON o.id = ord.id`

// Every line of those orders: an order's discount is shared between all of them.
const LINES = `
  WITH ${ORDERS_CTE}
  SELECT order_items.order_id, order_items.id, order_items.product_id, order_items.variant_id, order_items.sub_variant_id, order_items.is_digital,
         '' AS product_name, order_items.quantity, NULL AS unit, order_items.total_price, order_items.taxable_amount, order_items.tax_amount,
         CASE WHEN order_items.product_id = $1 THEN ${orderItemPiecesSql('order_items')} ELSE 0 END AS pieces, ${LINE_BUSINESS_PCT} AS business_pct,
         extra.total AS addons_total, extra.taxable AS addons_taxable, extra.tax AS addons_tax,
         CASE WHEN order_items.product_id = $1 THEN COALESCE(NULLIF(pv.cost_price, 0), p.cost_price) END AS buying_price,
         CASE WHEN order_items.sub_variant_id IS NOT NULL THEN false
              WHEN order_items.variant_id IS NOT NULL THEN COALESCE(pv.cost_price, 0) > 0 ELSE true END AS own_price,
         ${madeByUsSql({ sub: 'order_items.sub_variant_id' })} AS made_by_us, COALESCE(p.gst_percentage, 0) AS gst_percentage
    FROM ord
    JOIN order_items ON order_items.order_id = ord.id
    LEFT JOIN products p ON p.id = order_items.product_id
    LEFT JOIN product_variants pv ON pv.id = order_items.variant_id
    LEFT JOIN LATERAL (SELECT SUM(a.total_price) AS total, SUM(a.taxable_amount) AS taxable, SUM(a.tax_amount) AS tax
                         FROM order_item_addons a WHERE a.order_item_id = order_items.id) extra ON true`

const TAKEN = `(t.transaction_type = 'sale' OR (t.transaction_type = 'return' AND t.notes = '${CORRECTION}'))`

const TRACES = `
  WITH ${ORDERS_CTE}, ledger AS (
    SELECT t.reference_id AS order_id, t.variant_id, t.sub_variant_id, t.batch_id, t.lot_number, t.expiry_date, t.serial_number,
           -SUM(t.quantity_change) AS pieces, MAX(t.created_at) AS at
      FROM ord JOIN inventory_transactions t ON t.reference_type = 'order' AND t.reference_id = ord.id
     WHERE t.product_id = $1 AND ${TAKEN}
       AND (t.batch_id IS NOT NULL OR t.lot_number IS NOT NULL OR t.expiry_date IS NOT NULL OR t.serial_number IS NOT NULL)
     GROUP BY 1, 2, 3, 4, 5, 6, 7
  ), sold AS (
    SELECT l.order_id, NULL::uuid AS line_id, l.variant_id, l.sub_variant_id, l.batch_id, l.lot_number, l.expiry_date, l.serial_number, l.pieces, l.at
      FROM ledger l
    UNION ALL
    SELECT ps.order_id, ps.order_item_id, ps.variant_id, ps.sub_variant_id, ps.batch_id, NULL, NULL, ps.serial_number, NULL, COALESCE(ps.sold_at, now())
      FROM product_serials ps JOIN ord ON ord.id = ps.order_id
     WHERE ps.product_id = $1 AND ps.order_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.order_id = ps.order_id)
    UNION ALL
    SELECT oi.order_id, oi.id, oi.variant_id, oi.sub_variant_id, oi.batch_id, NULL, NULL, NULL, NULL, oi.created_at
      FROM order_items oi JOIN ord ON ord.id = oi.order_id
     WHERE oi.product_id = $1 AND oi.batch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.order_id = oi.order_id)
       AND NOT EXISTS (SELECT 1 FROM product_serials ps WHERE ps.order_id = oi.order_id AND ps.order_item_id = oi.id)
  )
  SELECT s.order_id, COALESCE(s.line_id, sn.order_item_id) AS line_id, $1::uuid AS product_id, s.variant_id, s.sub_variant_id, s.pieces, s.serial_number,
         COALESCE(s.lot_number, pb.lot_number) AS batch, COALESCE(s.expiry_date, pb.expiry_date)::text AS expiry_date,
         g.id AS grn_id, g.grn_number, po.id AS po_id, po.po_number, COALESCE(g.supplier_id, po.supplier_id) AS supplier_id, NULL AS supplier_name,
         paid.unit_cost, po.currency
    FROM sold s
    LEFT JOIN LATERAL (
      SELECT ps.grn_id, ps.batch_id, CASE WHEN ps.order_id = s.order_id THEN ps.order_item_id END AS order_item_id
        FROM product_serials ps WHERE ps.product_id = $1 AND ps.serial_number = s.serial_number
       ORDER BY (ps.order_id = s.order_id) DESC NULLS LAST, ps.received_at DESC LIMIT 1) sn ON true
    LEFT JOIN product_batches pb ON pb.id = COALESCE(s.batch_id, sn.batch_id)
    LEFT JOIN LATERAL (
      SELECT CASE WHEN COUNT(DISTINCT r.reference_id) = 1 THEN MIN(r.reference_id::text)::uuid END AS grn_id
        FROM inventory_transactions r
       WHERE COALESCE(sn.grn_id, pb.grn_id) IS NULL AND (pb.id IS NULL OR pb.notes LIKE 'Recreated on return of %')
         AND r.reference_type = 'grn' AND r.transaction_type = 'purchase' AND r.created_at <= s.at AND r.product_id = $1
         AND r.variant_id IS NOT DISTINCT FROM s.variant_id AND r.sub_variant_id IS NOT DISTINCT FROM s.sub_variant_id
         AND (r.serial_number = s.serial_number OR (s.serial_number IS NULL AND COALESCE(s.lot_number, s.expiry_date::text) IS NOT NULL
           AND r.lot_number IS NOT DISTINCT FROM s.lot_number AND r.expiry_date IS NOT DISTINCT FROM s.expiry_date))) lot ON true
    LEFT JOIN grns g ON g.id = COALESCE(sn.grn_id, pb.grn_id, lot.grn_id)
    LEFT JOIN purchase_orders po ON po.id = g.po_id
    LEFT JOIN LATERAL (
      SELECT SUM(gi.unit_cost * gi.quantity_received) / NULLIF(SUM(gi.quantity_received), 0) AS unit_cost FROM grn_items gi
       WHERE gi.grn_id = g.id AND gi.product_id = $1 AND gi.unit_cost > 0
         AND gi.variant_id IS NOT DISTINCT FROM s.variant_id AND gi.sub_variant_id IS NOT DISTINCT FROM s.sub_variant_id) paid ON true
   ORDER BY s.at, s.serial_number, batch`

const LEDGER = `
  WITH ${ORDERS_CTE}
  SELECT t.reference_id AS order_id, t.product_id, t.variant_id, t.sub_variant_id, COALESCE(-SUM(t.quantity_change) FILTER (WHERE ${TAKEN}), 0) AS sold,
         COALESCE(SUM(t.quantity_change) FILTER (WHERE ${SENT_BACK('t')}), 0) AS back
    FROM ord JOIN inventory_transactions t ON t.reference_type = 'order' AND t.reference_id = ord.id
   WHERE t.product_id = $1
   GROUP BY 1, 2, 3, 4`

// Each supplier once per option sold: its price for the option before the one for the whole product, a typed price before none.
const SUPPLIERS = `
  WITH ${ORDERS_CTE}
  SELECT DISTINCT ON (g.variant_id, g.sub_variant_id, ps.supplier_id) g.variant_id, g.sub_variant_id, ps.supplier_id, su.name AS supplier_name,
         ${supplierCostSql('ps')} AS unit_cost, ps.currency, ps.gst_inclusive, ps.is_preferred,
         CASE WHEN g.sub_variant_id IS NOT NULL THEN ps.sub_variant_id IS NOT NULL
              WHEN g.variant_id IS NOT NULL THEN ps.variant_id IS NOT NULL ELSE true END AS own
    FROM (SELECT DISTINCT oi.variant_id, oi.sub_variant_id FROM ord JOIN order_items oi ON oi.order_id = ord.id WHERE oi.product_id = $1) g
    JOIN product_suppliers ps ON ps.product_id = $1 AND ps.is_active AND ps.removed_at IS NULL
     AND (ps.sub_variant_id = g.sub_variant_id OR (ps.sub_variant_id IS NULL AND (ps.variant_id IS NULL OR ps.variant_id = g.variant_id)))
    JOIN suppliers su ON su.id = ps.supplier_id AND su.is_active IS DISTINCT FROM false
   ORDER BY g.variant_id, g.sub_variant_id, ps.supplier_id, (ps.unit_cost > 0) DESC, (ps.sub_variant_id IS NOT NULL) DESC, (ps.variant_id IS NOT NULL) DESC,
            ps.effective_date DESC, ps.created_at DESC`

type OfOrder = { order_id: string }
type OrderRow = { id: string; created_at: Date | string; day: string; counts: boolean; currency: string | null; discount_amount: number | string | null; business_discount_amount: number | string | null }
type LineRow = ProfitLineRow & OfOrder & { is_digital: boolean | null }

const num = (v: unknown) => Number(v) || 0
const grain = (r: { variant_id: string | null; sub_variant_id: string | null }) => `${r.variant_id ?? ''}:${r.sub_variant_id ?? ''}`
export const itemKey = (r: { variant_id: string | null; sub_variant_id: string | null }) => r.sub_variant_id ?? r.variant_id ?? 'product'

function byOrder<T extends OfOrder>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const r of rows) out.set(r.order_id, [...(out.get(r.order_id) ?? []), r])
  return out
}

/** What each of the product's lines kept of its sale and cost, as orderProfit works it out for the whole order. */
function earned(order: ProfitOrder, lines: LineRow[], traces: TraceRow[], ledger: LedgerRow[], suppliers: SupplierRow[]) {
  const done = orderProfit({ order, lines, traces, ledger, suppliers })
  // As Finance takes them off: a refund by its share of the total, returned goods by their share of what was taken.
  const refunded = done.state === 'refunded' ? 1 : num(order.total_amount) > 0 ? Math.min(1, num(order.refunded) / num(order.total_amount)) : 0
  const back = new Map(ledger.map(r => [grain(r), num(r.sold) > 0 ? Math.min(1, Math.max(0, num(r.back)) / num(r.sold)) : 0]))
  return new Map(
    done.lines.map((l, i) => {
      const returned = order.costed ? (back.get(grain(lines[i])) ?? 0) : 1
      return [l.id, l.cost == null ? null : { net: l.sales * (1 - refunded), cost: l.cost * (1 - returned), goods: l.cost }]
    })
  )
}

/** The product's order lines, oldest first. Without `money` no profit is read. */
export async function productSales(params: [product: string, from: string, to: string, before: string], money: boolean): Promise<SaleLine[]> {
  const [orders, lines, facts, traces, ledger, suppliers] = await Promise.all([
    queryMany<OrderRow>(ORDERS, params),
    queryMany<LineRow>(LINES, params),
    money ? queryMany<ProfitOrder & { id: string }>(MONEY, params) : [],
    money ? queryMany<TraceRow & OfOrder>(TRACES, params) : [],
    money ? queryMany<LedgerRow & OfOrder>(LEDGER, params) : [],
    money ? queryMany<Omit<SupplierRow, 'line_id'> & { variant_id: string | null; sub_variant_id: string | null }>(SUPPLIERS, params) : [],
  ])
  const of = { lines: byOrder(lines), traces: byOrder(traces), ledger: byOrder(ledger), money: new Map(facts.map(f => [f.id, f])) }
  return orders.flatMap((o): SaleLine[] => {
    const all = of.lines.get(o.id) ?? []
    const mine = all.filter(l => l.product_id === params[0])
    const off = num(o.discount_amount) + num(o.business_discount_amount) > 0 ? lineDiscounts(o, all) : new Map<string, number>()
    const fact = of.money.get(o.id)
    const from = mine.filter(l => !l.is_digital).flatMap(l => suppliers.filter(s => grain(s) === grain(l)).map(s => ({ ...s, line_id: l.id })))
    const got = fact ? earned(fact, all, of.traces.get(o.id) ?? [], of.ledger.get(o.id) ?? [], from) : null
    return mine.map(l => {
      const e = got?.get(l.id)
      return {
        order: o.id,
        at: new Date(o.created_at).getTime(),
        day: o.day,
        item: itemKey(l),
        pieces: num(l.pieces),
        value: num(l.total_price),
        paid: num(l.total_price) - (off.get(l.id) ?? 0),
        counts: o.counts,
        net: e?.net ?? null,
        cost: e?.cost ?? null,
        goods: e?.goods ?? null,
      }
    })
  })
}
