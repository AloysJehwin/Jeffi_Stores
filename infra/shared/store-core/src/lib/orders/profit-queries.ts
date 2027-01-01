import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { FREE_REPLACEMENT, SENT_BACK, SOLD, refundedBackOf } from '@/lib/finance/money-back'
import { LINE_BUSINESS_PCT } from '@/lib/orders/discount-share'
import { CORRECTION } from '@/lib/orders/stock-note'
import { supplierCostSql } from '@jeffi/api-contracts/src/list-price'
import { madeByUsSql } from '@jeffi/api-contracts/src/made-by-us'
import { orderItemPiecesSql, orderItemUnitSql } from '@/lib/orders/unit-conversion'
import { shippingChargeFactor } from '@/lib/payments/wallet'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { orderProfit, type LedgerRow, type OrderProfit, type ProfitLineRow, type ProfitOrder, type SupplierRow, type TraceRow } from './profit'

/** What the order took from stock, less what an order change put back (lib/orders/stock-correction.ts). */
const TAKEN = `(t.transaction_type = 'sale' OR (t.transaction_type = 'return' AND t.notes = '${CORRECTION}'))`

const ORDER = `
  SELECT o.status, o.payment_status, o.currency, public.store_currency() AS store_currency, o.total_amount, o.tax_amount,
         o.discount_amount, o.business_discount_amount, o.shipping_amount, o.cod_fee_amount, o.prices_include_tax,
         (o.tax_lines IS NOT NULL OR o.export_type IS NOT NULL) AS tax_on_delivery,
         COALESCE(${SOLD('o')}, false) AS sold, COALESCE(${FREE_REPLACEMENT('o')}, false) AS replacement,
         (o.payment_status = 'paid' OR EXISTS (SELECT 1 FROM inventory_transactions t
           WHERE t.reference_type = 'order' AND t.reference_id = o.id AND t.transaction_type = 'sale')) AS costed,
         ${refundedBackOf('o')} AS refunded, o.delhivery_billed_amount AS courier_bill
    FROM orders o WHERE o.id = $1`

const LINES = `
  SELECT order_items.id, order_items.product_id, order_items.variant_id, order_items.sub_variant_id, order_items.product_name,
         order_items.quantity, ${orderItemUnitSql('order_items')} AS unit, ${orderItemPiecesSql('order_items')} AS pieces,
         order_items.total_price, order_items.taxable_amount, order_items.tax_amount, ${LINE_BUSINESS_PCT} AS business_pct,
         extra.total AS addons_total, extra.taxable AS addons_taxable, extra.tax AS addons_tax,
         COALESCE(NULLIF(pv.cost_price, 0), p.cost_price) AS buying_price,
         CASE WHEN order_items.sub_variant_id IS NOT NULL THEN false
              WHEN order_items.variant_id IS NOT NULL THEN COALESCE(pv.cost_price, 0) > 0 ELSE true END AS own_price,
         ${madeByUsSql({ sub: 'order_items.sub_variant_id' })} AS made_by_us, COALESCE(p.gst_percentage, 0) AS gst_percentage
    FROM order_items
    LEFT JOIN products p ON p.id = order_items.product_id
    LEFT JOIN product_variants pv ON pv.id = order_items.variant_id
    LEFT JOIN LATERAL (SELECT SUM(a.total_price) AS total, SUM(a.taxable_amount) AS taxable, SUM(a.tax_amount) AS tax
                         FROM order_item_addons a WHERE a.order_item_id = order_items.id) extra ON true
   WHERE order_items.order_id = $1
   ORDER BY order_items.created_at, order_items.id`

// The receipt a piece came in with: its serial number's, else its batch's. A batch sold out is deleted, and one made
// again for a return knows no receipt: then the one receipt that brought in this lot (or serial number) before the sale.
const TRACES = `
  WITH ledger AS (
    SELECT t.product_id, t.variant_id, t.sub_variant_id, t.batch_id, t.lot_number, t.expiry_date, t.serial_number,
           -SUM(t.quantity_change) AS pieces, MAX(t.created_at) AS at
      FROM inventory_transactions t
     WHERE t.reference_type = 'order' AND t.reference_id = $1 AND ${TAKEN}
       AND (t.batch_id IS NOT NULL OR t.lot_number IS NOT NULL OR t.expiry_date IS NOT NULL OR t.serial_number IS NOT NULL)
     GROUP BY 1, 2, 3, 4, 5, 6, 7
  ), sold AS (
    SELECT NULL::uuid AS line_id, l.product_id, l.variant_id, l.sub_variant_id, l.batch_id, l.lot_number, l.expiry_date, l.serial_number, l.pieces, l.at
      FROM ledger l
    UNION ALL
    SELECT ps.order_item_id, ps.product_id, ps.variant_id, ps.sub_variant_id, ps.batch_id, NULL, NULL, ps.serial_number, NULL, COALESCE(ps.sold_at, now())
      FROM product_serials ps
     WHERE ps.order_id = $1 AND ps.order_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.product_id = ps.product_id)
    UNION ALL
    SELECT oi.id, oi.product_id, oi.variant_id, oi.sub_variant_id, oi.batch_id, NULL, NULL, NULL, NULL, oi.created_at
      FROM order_items oi
     WHERE oi.order_id = $1 AND oi.batch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.product_id = oi.product_id)
       AND NOT EXISTS (SELECT 1 FROM product_serials ps WHERE ps.order_id = $1 AND ps.order_item_id = oi.id)
  )
  SELECT COALESCE(s.line_id, sn.order_item_id) AS line_id, s.product_id, s.variant_id, s.sub_variant_id, s.pieces, s.serial_number,
         COALESCE(s.lot_number, pb.lot_number) AS batch, COALESCE(s.expiry_date, pb.expiry_date)::text AS expiry_date,
         g.id AS grn_id, g.grn_number, po.id AS po_id, po.po_number, su.id AS supplier_id, su.name AS supplier_name,
         paid.unit_cost, po.currency
    FROM sold s
    LEFT JOIN LATERAL (
      SELECT ps.grn_id, ps.batch_id, CASE WHEN ps.order_id = $1 THEN ps.order_item_id END AS order_item_id
        FROM product_serials ps WHERE ps.product_id = s.product_id AND ps.serial_number = s.serial_number
       ORDER BY (ps.order_id = $1) DESC NULLS LAST, ps.received_at DESC LIMIT 1) sn ON true
    LEFT JOIN product_batches pb ON pb.id = COALESCE(s.batch_id, sn.batch_id)
    LEFT JOIN LATERAL (
      SELECT CASE WHEN COUNT(DISTINCT r.reference_id) = 1 THEN MIN(r.reference_id::text)::uuid END AS grn_id
        FROM inventory_transactions r
       WHERE COALESCE(sn.grn_id, pb.grn_id) IS NULL AND (pb.id IS NULL OR pb.notes LIKE 'Recreated on return of %')
         AND r.reference_type = 'grn' AND r.transaction_type = 'purchase' AND r.created_at <= s.at AND r.product_id = s.product_id
         AND r.variant_id IS NOT DISTINCT FROM s.variant_id AND r.sub_variant_id IS NOT DISTINCT FROM s.sub_variant_id
         AND (r.serial_number = s.serial_number OR (s.serial_number IS NULL AND COALESCE(s.lot_number, s.expiry_date::text) IS NOT NULL
           AND r.lot_number IS NOT DISTINCT FROM s.lot_number AND r.expiry_date IS NOT DISTINCT FROM s.expiry_date))) lot ON true
    LEFT JOIN grns g ON g.id = COALESCE(sn.grn_id, pb.grn_id, lot.grn_id)
    LEFT JOIN purchase_orders po ON po.id = g.po_id
    LEFT JOIN suppliers su ON su.id = COALESCE(g.supplier_id, po.supplier_id)
    LEFT JOIN LATERAL (
      SELECT SUM(gi.unit_cost * gi.quantity_received) / NULLIF(SUM(gi.quantity_received), 0) AS unit_cost FROM grn_items gi
       WHERE gi.grn_id = g.id AND gi.product_id = s.product_id AND gi.unit_cost > 0
         AND gi.variant_id IS NOT DISTINCT FROM s.variant_id AND gi.sub_variant_id IS NOT DISTINCT FROM s.sub_variant_id) paid ON true
   ORDER BY s.at, s.serial_number, batch`

const LEDGER = `
  SELECT t.product_id, t.variant_id, t.sub_variant_id, COALESCE(-SUM(t.quantity_change) FILTER (WHERE ${TAKEN}), 0) AS sold,
         COALESCE(SUM(t.quantity_change) FILTER (WHERE ${SENT_BACK('t')}), 0) AS back
    FROM inventory_transactions t WHERE t.reference_type = 'order' AND t.reference_id = $1
   GROUP BY 1, 2, 3`

// Each supplier once per line: its price for the option before the one for the whole product, a typed price before none.
const SUPPLIERS = `
  SELECT DISTINCT ON (oi.id, ps.supplier_id) oi.id AS line_id, ps.supplier_id, su.name AS supplier_name,
         ${supplierCostSql('ps')} AS unit_cost, ps.list_price, ps.discount_pct, ps.currency, ps.gst_inclusive, ps.is_preferred,
         CASE WHEN oi.sub_variant_id IS NOT NULL THEN ps.sub_variant_id IS NOT NULL
              WHEN oi.variant_id IS NOT NULL THEN ps.variant_id IS NOT NULL ELSE true END AS own
    FROM order_items oi
    JOIN product_suppliers ps ON ps.product_id = oi.product_id AND ps.is_active AND ps.removed_at IS NULL
     AND (ps.sub_variant_id = oi.sub_variant_id OR (ps.sub_variant_id IS NULL AND (ps.variant_id IS NULL OR ps.variant_id = oi.variant_id)))
    JOIN suppliers su ON su.id = ps.supplier_id AND su.is_active IS DISTINCT FROM false
   WHERE oi.order_id = $1 AND NOT oi.is_digital
   ORDER BY oi.id, ps.supplier_id, (ps.unit_cost > 0) DESC, (ps.sub_variant_id IS NOT NULL) DESC, (ps.variant_id IS NOT NULL) DESC,
            ps.effective_date DESC, ps.created_at DESC`

/** What the courier's bill cost the store: the wallet's charge for it, or the bill itself on the store's own account. */
async function courierCost(billed: ProfitOrder['courier_bill']): Promise<number | null> {
  if (!Number(billed)) return null
  const factor = await billingTenantId().then(shippingChargeFactor).catch(() => null)
  return Math.round(Number(billed) * (factor ?? 1) * 100) / 100
}

/** The order's profit; null when there is no such order. */
export async function loadOrderProfit(orderId: string): Promise<OrderProfit | null> {
  const order = await queryOne<ProfitOrder>(ORDER, [orderId])
  if (!order) return null
  const [lines, traces, ledger, suppliers, courier_bill] = await Promise.all([
    queryMany<ProfitLineRow>(LINES, [orderId]),
    queryMany<TraceRow>(TRACES, [orderId]),
    queryMany<LedgerRow>(LEDGER, [orderId]),
    queryMany<SupplierRow>(SUPPLIERS, [orderId]),
    courierCost(order.courier_bill),
  ])
  return orderProfit({ order: { ...order, courier_bill }, lines: lines ?? [], traces: traces ?? [], ledger: ledger ?? [], suppliers: suppliers ?? [] })
}
