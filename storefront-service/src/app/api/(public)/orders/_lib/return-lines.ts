import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { addonTotalsByItem } from '@/lib/catalog/product-addons'
import { LINE_BUSINESS_PCT, lineDiscounts } from '@/lib/orders/discount-share'
import { soldUnitPrice } from '@/lib/orders/unit-price'

type OrderMoney = {
  id: string
  currency?: string | null
  prices_include_tax?: boolean | null
  discount_amount?: unknown
  business_discount_amount?: unknown
}

/**
 * What each line of an order gives back when all of it is returned, by line id: its price, the add-ons bought with it
 * and a tax that came on top, less its share of the order's coupon and business discount. createReturnRequest
 * (lib/orders/returns) stores the same sum, in proportion to the part sent back.
 */
export async function returnableLineSums(order: OrderMoney): Promise<Record<string, number>> {
  const lines = await queryMany<{ id: string; quantity: string; unit_price: string; tax_amount: string | null; total_price: string; business_pct: string | null }>(
    `SELECT id::text AS id, quantity, unit_price, tax_amount, total_price, ${LINE_BUSINESS_PCT} AS business_pct FROM order_items WHERE order_id = $1`,
    [order.id]
  )
  if (!lines?.length) return {}
  const onTop = order.prices_include_tax === false
  const addons = await addonTotalsByItem(lines.map(l => l.id), { withTax: onTop })
  const discounted = (Number(order.discount_amount) || 0) + (Number(order.business_discount_amount) || 0) > 0
  const off = discounted ? lineDiscounts(order, lines) : new Map<string, number>()
  return Object.fromEntries(
    lines.map(l => {
      const whole = (Number(l.quantity) || 0) * soldUnitPrice(l) + (addons.get(l.id) ?? 0) + (onTop ? Number(l.tax_amount) || 0 : 0)
      return [l.id, Math.round((whole - (off.get(l.id) ?? 0)) * 100) / 100]
    })
  )
}
