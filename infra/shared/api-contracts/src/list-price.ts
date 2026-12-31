// A supplier's list price: what its catalogue says for one piece, without tax, and the discount it gives on that. The
// buying price (product_suppliers.unit_cost, without tax) is worked out from the two; without a list price it is typed.

type Num = number | string | null | undefined

/** Four decimals: a screw is listed at ₹0.4725. */
export const LIST_PRICE_DECIMALS = 4
const MAX_LIST_PRICE = 9_999_999_999

const read = (v: Num) => (v == null || v === '' ? null : Number(typeof v === 'string' ? v.replace(/[\p{Sc},%\s]/gu, '') : v))
const round = (n: number, decimals: number) => Math.round(Number((n * 10 ** decimals).toFixed(4))) / 10 ** decimals

/** The list price less the discount, to a hundredth of a paisa; null without a list price, or with an impossible discount. */
export function priceAfterDiscount(listPrice: Num, discountPct: Num): number | null {
  const list = read(listPrice)
  const pct = read(discountPct) ?? 0
  if (!list || !(list > 0) || !(pct >= 0 && pct <= 100)) return null
  return round((list * (100 - pct)) / 100, 4)
}

/** The discount that brings the list price to `cost`; null when nothing does (no list price, or a dearer cost). */
export function discountFor(listPrice: Num, cost: Num): number | null {
  const list = read(listPrice)
  const paid = read(cost)
  if (!list || !(list > 0) || paid == null || !(paid >= 0) || paid > list) return null
  return round((1 - paid / list) * 100, 4)
}

export interface SupplierPrice {
  /** Per piece; without tax unless `gst_inclusive`. */
  unit_cost: number
  gst_inclusive: boolean
  list_price: number | null
  discount_pct: number | null
}

/** A typed row's price as it is saved: worked out from the list price when there is one. Null: not a price. */
export function supplierPrice(row: { unit_cost?: Num; gst_inclusive?: unknown; list_price?: Num; discount_pct?: Num }): SupplierPrice | null {
  const list = read(row.list_price)
  if (list) {
    const buy = priceAfterDiscount(list, row.discount_pct)
    if (buy == null || list > MAX_LIST_PRICE) return null
    return { unit_cost: round(buy, 2), gst_inclusive: false, list_price: round(list, LIST_PRICE_DECIMALS), discount_pct: round(read(row.discount_pct) ?? 0, 4) }
  }
  const cost = read(row.unit_cost)
  if (Number.isNaN(list) || cost == null || !Number.isFinite(cost) || cost < 0) return null
  return { unit_cost: round(cost, 2), gst_inclusive: !!row.gst_inclusive, list_price: null, discount_pct: null }
}

/**
 * What an edit makes of a saved price. A new list price or discount gives the buying price; a buying price typed alone
 * keeps the list price and changes the discount, and lets go of a list price it is dearer than. Null: not a price.
 */
export function editedPrice(cur: { unit_cost: Num; gst_inclusive?: unknown; list_price?: Num; discount_pct?: Num }, edit: Partial<Record<'unit_cost' | 'list_price' | 'discount_pct', Num>> & { gst_inclusive?: unknown }): SupplierPrice | null {
  const was = { list: read(cur.list_price) || null, pct: read(cur.discount_pct) ?? 0, cost: read(cur.unit_cost) ?? 0 }
  const list = edit.list_price === undefined ? was.list : read(edit.list_price) || null
  const pct = edit.discount_pct === undefined ? was.pct : (read(edit.discount_pct) ?? 0)
  const cost = edit.unit_cost === undefined ? was.cost : read(edit.unit_cost)
  const inclusive = edit.gst_inclusive === undefined ? cur.gst_inclusive : edit.gst_inclusive
  if (!list) return supplierPrice({ unit_cost: cost, gst_inclusive: inclusive })
  const listed = list !== was.list || pct !== was.pct
  // Typed with tax in it: a price of its own.
  if (!listed && edit.gst_inclusive && !cur.gst_inclusive) return supplierPrice({ unit_cost: cost, gst_inclusive: true })
  if (listed || cost === was.cost) return supplierPrice({ list_price: list, discount_pct: pct })
  const off = discountFor(list, cost)
  return off == null ? supplierPrice({ unit_cost: cost }) : supplierPrice({ unit_cost: cost, list_price: list, discount_pct: off })
}

const EXACT = (a: string) => `ROUND(${a}.list_price * (100 - COALESCE(${a}.discount_pct, 0)) / 100, 4)`

/** SQL: a link's price per piece with the decimals its list price gives it; `unit_cost` holds two. */
export const supplierCostSql = (a: string) =>
  `CASE WHEN ${a}.list_price > 0 AND ROUND(${EXACT(a)}, 2) = ${a}.unit_cost THEN ${EXACT(a)} ELSE ${a}.unit_cost END`

/** SQL: the list price and the discount a link keeps when its price becomes `cost` (editedPrice's rule for a price typed alone). */
export const keptListPriceSql = (a: string, cost: string) => {
  const kept = `${a}.list_price > 0 AND ${a}.list_price >= ${cost}`
  return { list_price: `CASE WHEN ${kept} THEN ${a}.list_price END`, discount_pct: `CASE WHEN ${kept} THEN ROUND((1 - ${cost} / ${a}.list_price) * 100, 4) END` }
}
