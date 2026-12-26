import { contentLabel, sellingUnitPrice } from './selling-units'

// What a card, a list or the wishlist says a product costs, shared by the web apps and the app. Where the shop sells packs it is
// one pack's price, "₹236.00 / box", with what the pack holds in small: "1 box = 10 pc · Min: 5".

/** The pack a product is sold by: what its name and size are said with, and how many at least. */
export interface SoldPack {
  unit: string
  display_label: string | null
  dimension: string | null
  factor: number
  min_qty: number
  qty_step: number
}

/** The `sold_as` column of a list query (store-core soldAsSql): the cheapest that can be bought. */
export interface SoldAs {
  /** Of one piece, GST-inclusive, with its ex-GST price; `shown` is the one the store shows. */
  price: number
  price_ex_gst: number | null
  shown: number
  mrp: number | null
  prior_price: { price: number; priceExGst: number | null; since: string | null } | null
  pack: SoldPack | null
}

const clean = (n: number) => Math.round(n * 1e4) / 1e4

/**
 * A product row with the prices of what is sold: where the shop sells packs they are one pack's, and `pack` names it. Of a
 * product with options they are the cheapest one's, its MRP too. Any other row stays as it is.
 */
export function asSold<T>(row: T): T & { pack?: SoldPack } {
  if (!row || typeof row !== 'object' || !('sold_as' in row)) return row as T & { pack?: SoldPack }
  const { sold_as, ...rest } = row as Record<string, unknown>
  const sold = sold_as as SoldAs | null
  const out = rest as Record<string, unknown>
  if (out.has_variants && Number(out.variant_min_price) > 0 && 'mrp' in out && 'variant_min_mrp' in out) out.mrp = out.variant_min_mrp
  if (!sold || (!sold.pack && (!out.has_variants || Number(out.variant_min_price) === Number(sold.shown)))) return out as T & { pack?: SoldPack }
  const each = (n: number | null | undefined) => (n == null ? null : clean(sellingUnitPrice(Number(n), sold.pack?.factor)))
  const set = (key: string, value: unknown) => {
    if (key in out) out[key] = value
  }
  if (out.has_variants) set('variant_min_price', each(sold.shown))
  else {
    set('base_price', each(sold.price))
    set('price_ex_gst', each(sold.price_ex_gst))
  }
  set('mrp', each(sold.mrp))
  set('variant_min_mrp', each(sold.mrp))
  const prior = sold.prior_price
  set('prior_price', prior && { price: each(prior.price), priceExGst: each(prior.priceExGst), since: prior.since })
  if (sold.pack) out.pack = sold.pack
  return out as T & { pack?: SoldPack }
}

export type UnitWord = (unit: string | null | undefined, dimension?: string | null) => string

const packName = (pack: SoldPack, word: UnitWord) => word(pack.display_label ?? pack.unit, pack.dimension)

/** A price with the pack it is for; a price of one piece stays as it is. */
export const perPack = (price: string, pack: SoldPack | null | undefined, word: UnitWord) => (pack ? `${price} / ${packName(pack, word)}` : price)

/** What one pack holds and how many are the least (`min`: ui.quantity.min). */
export function packNote(pack: SoldPack, word: UnitWord, number: (n: number, digits: number) => string, min: (value: string) => string) {
  const holds = `1 ${packName(pack, word)} = ${number(Number(pack.factor), 6)} ${word(contentLabel([], pack), pack.dimension)}`
  const least = Number(pack.min_qty)
  return least > 1 ? `${holds} · ${min(number(least, 3))}` : holds
}
