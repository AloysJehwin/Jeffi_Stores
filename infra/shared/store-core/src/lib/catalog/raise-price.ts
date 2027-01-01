import { round2 } from '@/lib/catalog/gst'

type Num = string | number | null | undefined
const num = (v: Num) => Number(v) || 0

/**
 * An item's prices after a raise by `pct` percent. MRP and selling price go up together, so it keeps the discount it
 * really sells at; the stored percentages (its own, then the product's) count only where it has no price yet.
 */
export function raisePrice(
  row: { mrp_ex_gst?: Num; price_ex_gst?: Num; discount_pct?: Num },
  pct: number,
  gstPct: number,
  productDiscount?: Num
) {
  const up = 1 + pct / 100
  const gst = 1 + gstPct / 100
  const mrpEx = round2(num(row.mrp_ex_gst) * up)
  const price = num(row.price_ex_gst)
  const priceEx = price > 0 ? Math.min(mrpEx, round2(price * up)) : round2(mrpEx * (1 - (num(row.discount_pct) || num(productDiscount)) / 100))
  return { mrp_ex_gst: mrpEx, mrp: round2(mrpEx * gst), price_ex_gst: priceEx, base_price: round2(priceEx * gst) }
}
