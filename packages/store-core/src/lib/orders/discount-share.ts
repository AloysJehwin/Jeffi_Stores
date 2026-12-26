import { discountShares, lessBusiness } from '@jeffi/gst'
import { moneyCurrency } from '@/lib/orders/store-money'

/** A business buyer's agreed discount on an order line's category, as the tax reads it (0: none). For a query on order_items. */
export const LINE_BUSINESS_PCT = `COALESCE((SELECT d.discount_pct FROM orders bo JOIN products bp ON bp.id = order_items.product_id
    JOIN business_discounts d ON d.user_id = bo.user_id AND d.category_id = bp.category_id WHERE bo.id = order_items.order_id), 0)`

/** Each line's part of the order's coupon and business discount, by line id; a cent left over goes in id order, as in the tax. */
export function lineDiscounts(
  order: { discount_amount?: unknown; business_discount_amount?: unknown; currency?: string | null },
  given: Array<{ id: string; total_price: unknown; business_pct?: unknown }>
): Map<string, number> {
  const lines = [...given].sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0))
  const shares = discountShares(
    lines.map(l => Number(l.total_price) || 0),
    Number(order.discount_amount) || 0,
    Number(order.business_discount_amount) || 0,
    moneyCurrency(order.currency),
    lines.map(l => Number(l.business_pct) || 0)
  )
  return new Map(lines.map((l, k) => [String(l.id), shares[k]]))
}

/** Each line's part of the business discount alone, by line id, as lineDiscounts takes it before the coupon. */
export function lineBusinessShares(
  order: { business_discount_amount?: unknown; currency?: string | null },
  lines: Array<{ id: string; total_price: unknown; business_pct?: unknown }>
): Map<string, number> {
  const currency = moneyCurrency(order.currency)
  const amounts = lines.map(l => Number(l.total_price) || 0)
  const left = lessBusiness(amounts, lines.map(l => Number(l.business_pct) || 0), Number(order.business_discount_amount) || 0, currency)
  return new Map(lines.map((l, k) => [String(l.id), amounts[k] - left[k]]))
}
