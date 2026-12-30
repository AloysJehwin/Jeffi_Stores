import type { PoolClient } from 'pg'
import { round2 } from '@/lib/catalog/gst'
import { roundStoreMoney } from '@/lib/orders/store-money'

/**
 * Re-sum the order's lines into its totals (same formula as checkout: subtotal − discounts + shipping + COD fee, plus
 * the services and warranties bought with the lines). Discounts are replaced when given, else kept.
 */
export async function recalcOrderTotals(
  client: PoolClient,
  orderId: string,
  gstEnabled: boolean,
  discounts?: { coupon: number; business: number }
): Promise<number> {
  const s = (
    await client.query(
      `SELECT COALESCE(SUM(total_price) FILTER (WHERE NOT addon),0) AS subtotal, COALESCE(SUM(total_price) FILTER (WHERE addon),0) AS addons,
              COALESCE(SUM(taxable_amount),0) AS taxable, COALESCE(SUM(cgst_amount),0) AS cgst, COALESCE(SUM(sgst_amount),0) AS sgst,
              COALESCE(SUM(igst_amount),0) AS igst, COALESCE(SUM(tax_amount),0) AS tax
         FROM (SELECT total_price, taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_amount, false AS addon FROM order_items WHERE order_id = $1
               UNION ALL
               SELECT total_price, taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_amount, true FROM order_item_addons WHERE order_id = $1) l`,
      [orderId]
    )
  ).rows[0]
  const cur = (
    await client.query(
      `SELECT discount_amount, business_discount_amount, shipping_amount, cod_fee_amount, currency FROM orders WHERE id = $1`,
      [orderId]
    )
  ).rows[0]
  const money = (n: number) => roundStoreMoney(n, cur.currency)
  const subtotal = money(Number(s.subtotal))
  const coupon = money(discounts ? discounts.coupon : Number(cur.discount_amount || 0))
  const business = money(discounts ? discounts.business : Number(cur.business_discount_amount || 0))
  const addons = money(Number(s.addons || 0))
  const total = money(Math.max(0, subtotal - coupon - business + Number(cur.shipping_amount || 0) + Number(cur.cod_fee_amount || 0)) + addons)
  const g = (v: unknown) => (gstEnabled ? round2(Number(v)) : 0)
  await client.query(
    `UPDATE orders SET subtotal = $1, taxable_amount = $2, cgst_amount = $3, sgst_amount = $4, igst_amount = $5,
       tax_amount = $6, discount_amount = $7, business_discount_amount = $8, addons_amount = $9, total_amount = $10, updated_at = NOW()
     WHERE id = $11`,
    [subtotal, g(s.taxable), g(s.cgst), g(s.sgst), g(s.igst), g(s.tax), coupon, business, addons, total, orderId]
  )
  return total
}
