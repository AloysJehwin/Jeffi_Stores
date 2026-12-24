import type { CartLine } from '../../api/cart'
import { inr } from '../../lib/format'
import { unitSymbol } from '../../../../../packages/api-contracts/src/unit-symbol'

// Cart pricing exactly as the web's CartContext (getCartTotal / getCartTax) and digital-lines.ts compute it.

export const money = (n: number | string | null | undefined) => `₹${inr(n)}`

/** ft2 → ft², "Pack of 12" as typed (unitSymbol, the web's rule). */
export const unitText = (label: string | null | undefined): string => unitSymbol(label)

/** Trim float noise: 1.500000 → "1.5". */
export const qtyText = (q: number | string) => Number(Number(q).toFixed(6)).toString()

export function pickUnitPrice(inclusive: unknown, exGst: unknown, gstEnabled: boolean): number {
  const incl = Number(inclusive ?? 0)
  if (gstEnabled) return incl
  const ex = exGst == null ? null : Number(exGst)
  return ex != null && ex > 0 ? ex : incl
}

export const isCustomQty = (item: CartLine) =>
  !!(item.cart_item_unit?.dimension && item.cart_item_unit.dimension !== 'count')

export const unitFactor = (item: CartLine) =>
  !isCustomQty(item) && item.cart_item_unit?.factor ? Number(item.cart_item_unit.factor) : 1

export const inclusiveUnit = (item: CartLine) =>
  Number(item.sub_variant?.price ?? item.variant?.price ?? item.products.base_price)

export const exGstUnit = (item: CartLine) =>
  item.sub_variant?.price_ex_gst ?? item.variant?.price_ex_gst ?? item.products.price_ex_gst

/** GET /api/cart's factor of the unit bought (buy_mode), for every dimension; an answer without it keeps the count unit's. */
const boughtFactor = (item: CartLine) => {
  const raw = (item as CartLine & { unit_factor?: number | string | null }).unit_factor
  const f = raw === undefined ? unitFactor(item) : Number(raw)
  return f > 0 ? f : 1
}

/** GST off: one of the unit bought at the ex-GST price, to the paisa, as the order charges it (the web's cart-line-price.ts). */
export const exGstLinePrice = (item: CartLine) =>
  parseFloat((pickUnitPrice(inclusiveUnit(item), exGstUnit(item), false) * boughtFactor(item)).toFixed(2))

/** One of the unit bought, as the total and the order charge it: ex-GST when GST is off. */
export const linePrice = (item: CartLine, gstEnabled: boolean): number =>
  !gstEnabled ? exGstLinePrice(item) : isCustomQty(item) ? Number(item.price_at_addition) : inclusiveUnit(item) * unitFactor(item)

/** The MRP of one piece on the shown price's basis: without GST when GST is off (the web's cartLineMrp). */
export function lineMrp(item: CartLine, gstEnabled: boolean): number | null {
  const mrp = item.sub_variant?.mrp ?? item.variant?.mrp ?? item.products.mrp ?? null
  if (mrp === null) return null
  const rate = Number(item.products.gst_percentage || 0)
  return !gstEnabled && rate > 0 ? parseFloat((Number(mrp) / (1 + rate / 100)).toFixed(2)) : Number(mrp)
}

export const isDigitalLine = (item: CartLine) => item.is_digital === true || item.products?.is_digital === true

export const primaryImage = (item: CartLine) =>
  item.products.product_images?.find(i => i.is_primary) || item.products.product_images?.[0] || null

export const lineSku = (item: CartLine) => item.sub_variant?.sku || item.variant?.sku || item.products.sku

/** `discountFor`: a business account's per-category discount, in percent (the business cart's total). */
export function cartTotal(items: CartLine[], gstEnabled: boolean, discountFor?: (categoryId: string | null) => number): number {
  return items.reduce((total, item) => {
    const pct = !isCustomQty(item) && discountFor ? discountFor(item.products.category_id) : 0
    return total + linePrice(item, gstEnabled) * (1 - pct / 100) * Number(item.quantity)
  }, 0)
}

export function cartTax(items: CartLine[], gstEnabled: boolean): number {
  if (!gstEnabled) return 0
  return items.reduce((tax, item) => {
    const price = isCustomQty(item) ? Number(item.price_at_addition) : inclusiveUnit(item) * unitFactor(item)
    const rate = Number(item.products.gst_percentage || 0)
    const lineTotal = price * Number(item.quantity)
    return tax + (lineTotal - lineTotal / (1 + rate / 100))
  }, 0)
}

export function digitalLinesSubtotal(items: CartLine[], gstEnabled: boolean): number {
  return items.reduce((sum, item) => {
    if (!isDigitalLine(item)) return sum
    return sum + pickUnitPrice(item.products?.base_price, item.products?.price_ex_gst, gstEnabled) * Number(item.quantity)
  }, 0)
}
