// What a cart line costs: one rule for the order routes, order-commit and the checkout screens. Pure, so client code can use it.
import { round2 } from '@/lib/catalog/gst'
import { pickUnitPrice } from '@/lib/catalog/pricing'
import { roundStoreLine, roundStoreMoney } from '@/lib/orders/store-money'

type Price = number | null | undefined

export interface PricedCartLine {
  quantity?: number | string
  price_at_addition?: number | string | null
  /** Factor of the unit bought (buy_mode) in the set in force; none when one piece is bought. */
  unit_factor?: number | string | null
  /** The cart answer's unit row (buy_unit), read only when the line came without unit_factor. */
  cart_item_unit?: { factor?: number | string | null; dimension?: string | null } | null
  /** The store's currency, when the line was read with it; INR when not. */
  currency?: string | null
  products: { base_price?: Price; price_ex_gst?: Price }
  variant?: { price?: Price; price_ex_gst?: Price } | null
  sub_variant?: { price?: Price; price_ex_gst?: Price } | null
}

/**
 * One of the unit bought. GST on: the price saved when it was added, which holds the unit's factor, else the inclusive
 * price. GST off: the ex-GST price (the inclusive one when it has none) times the unit's factor, rounded in the store's
 * currency, as buy now charges it.
 */
export function cartLineUnitPrice(item: PricedCartLine, gstEnabled: boolean, currency: string | null | undefined = item.currency): number {
  if (gstEnabled) {
    const saved = Number(item.price_at_addition)
    return saved > 0 ? saved : Number(item.sub_variant?.price ?? item.variant?.price ?? item.products.base_price)
  }
  const price = pickUnitPrice(
    {
      inclusive: item.sub_variant?.price ?? item.variant?.price ?? item.products.base_price,
      exGst: item.sub_variant?.price_ex_gst ?? item.variant?.price_ex_gst ?? item.products.price_ex_gst,
    },
    false
  )
  return roundStoreMoney(price * boughtFactor(item), currency)
}

/** A line read without unit_factor (a cart answer from before it) keeps the count unit's factor the screens applied. */
function boughtFactor(item: PricedCartLine): number {
  const unit = item.cart_item_unit
  const factor =
    item.unit_factor !== undefined ? Number(item.unit_factor) : unit && (!unit.dimension || unit.dimension === 'count') ? Number(unit.factor) : 1
  return factor > 0 ? factor : 1
}

/** The line at its quantity. INR keeps the plain product; other currencies round it, so 2.5 m at ¥333 is whole yen. */
export function cartLineTotal(item: PricedCartLine, gstEnabled: boolean, currency: string | null | undefined = item.currency): number {
  return roundStoreLine(cartLineUnitPrice(item, gstEnabled, currency) * Number(item.quantity), currency)
}

interface LineMrp {
  products: { mrp?: Price; gst_percentage?: Price }
  variant?: { mrp?: Price } | null
  sub_variant?: { mrp?: Price } | null
}

/** The MRP of one piece on the shown price's basis: without GST when GST is off, as the product page shows it. */
export function cartLineMrp(item: LineMrp, gstEnabled: boolean): number | null {
  const mrp = item.sub_variant?.mrp ?? item.variant?.mrp ?? item.products.mrp ?? null
  if (mrp === null) return null
  const rate = Number(item.products.gst_percentage || 0)
  return !gstEnabled && rate > 0 ? round2(Number(mrp) / (1 + rate / 100)) : Number(mrp)
}
