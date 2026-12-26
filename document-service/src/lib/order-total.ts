import { roundStoreMoney } from './doc-region'

const n = (v: unknown) => Number(v) || 0

/** What an order's total holds beside its lines, as columns of orders. */
export const ORDER_EXTRAS = 'discount_amount, business_discount_amount, shipping_amount, cod_fee_amount, addons_amount'

/** The total of an order whose lines come to `lines`: less its discounts, plus delivery, the cash-on-delivery fee and its
 *  paid services (store-core's recalcOrderTotals). An invoice typed in has none of them. */
export function orderTotal(lines: number, order: Record<string, unknown>, currency?: string | null): number {
  const goods = lines - n(order.discount_amount) - n(order.business_discount_amount) + n(order.shipping_amount) + n(order.cod_fee_amount)
  return roundStoreMoney(Math.max(0, goods) + n(order.addons_amount), currency)
}
