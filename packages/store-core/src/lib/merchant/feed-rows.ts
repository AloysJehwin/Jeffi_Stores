import { queryMany } from '@/lib/shared/db'
import { attachPriorPrices } from '@/lib/catalog/prior-price'
import { asSmallestBuy, smallestAmount, type BuyUnitRow } from '@/lib/catalog/smallest-buy'
import { subOptionOnOffer, withSubOptionOnOffer } from '@/lib/catalog/sub-option-on-offer'

// Product rows as the Google and Meta feeds price them: every price is that of the smallest amount that can be bought. An option
// with sub-options has the price and the stock of one of them, and its link (linkSku) opens that one.

interface Parts {
  id: string
  units: BuyUnitRow[] | null
  subs: { id: string; variant_id: string; sku: string; stock_status: string; price: number | null }[] | null
}

/** The selling units and sub-options of the products that have any. */
const PARTS_SQL = `
  SELECT p.id,
         (SELECT json_agg(json_build_object('variant_id', pu.variant_id, 'sub_variant_id', pu.sub_variant_id, 'unit', pu.unit, 'factor', pu.factor,
                   'is_base', pu.is_base, 'dimension', pu.dimension, 'min_qty', pu.min_qty, 'qty_step', pu.qty_step))
            FROM product_units pu WHERE pu.product_id = p.id) AS units,
         (SELECT json_agg(json_build_object('id', sv.id, 'variant_id', sv.variant_id, 'sku', sv.sku, 'stock_status', sv.stock_status, 'price', sv.price,
                   'price_ex_gst', sv.price_ex_gst, 'mrp', sv.mrp, 'weight_grams', sv.weight_grams) ORDER BY sv.sku)
            FROM product_sub_variants sv WHERE sv.product_id = p.id AND sv.is_active = true) AS subs
    FROM products p
   WHERE p.id = ANY($1::uuid[])
     AND (EXISTS (SELECT 1 FROM product_units pu WHERE pu.product_id = p.id)
       OR EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.product_id = p.id AND sv.is_active = true))`

const partsOf = async (ids: string[]) => new Map(((await queryMany<Parts>(PARTS_SQL, [[...new Set(ids)]])) ?? []).map(f => [f.id, f]))

/** The rows with the prices of the smallest amount. An option without a price of its own keeps none, so it stays out of a feed. */
export async function atSmallestBuy<T extends { id: string }>(rows: T[]): Promise<T[]> {
  if (!rows.length) return rows
  const parts = await partsOf(rows.map(r => r.id))
  return rows.map(row => {
    const own = parts.get(row.id)
    if (!own) return row
    const variants = (row as { product_variants?: any[] }).product_variants
    return asSmallestBuy(
      withSubOptionOnOffer({
        ...row,
        product_units: own.units ?? [],
        ...(variants && { product_variants: variants.map(v => ({ ...v, sub_variants: v.price == null ? [] : (own.subs ?? []).filter(s => s.variant_id === v.id) })) }),
      })
    )
  })
}

/** The same with the 30-day prior prices beside them, which a feed's sale price needs. */
export const feedRows = async <T extends { id: string }>(rows: T[]) => atSmallestBuy(await attachPriorPrices(rows))

/** The product or option of one offer, at the price and cost the catalogue has for a piece; the ex-GST price is of the same level. */
export interface OfferPiece {
  product_id: string | null
  variant_id: string | null
  price: unknown
  price_ex_gst: unknown
  cost: unknown
  gst_percentage: unknown
}

/** What the feed sells as that offer: `pieces` (10 of a box of ten), at the price and cost of one. */
export interface OfferedPieces {
  pieces: number
  /** The sub-option whose own price it is. */
  subVariantId: string | null
  price: number | null
  priceExGst: number | null
  cost: number | null
  /** What is left of a price without GST. */
  exRatio: number
}

const amount = (v: unknown) => (v == null ? null : Number(v))

export async function asOffered(offers: OfferPiece[]): Promise<OfferedPieces[]> {
  const parts = await partsOf(offers.flatMap(o => o.product_id ?? []))
  return offers.map(o => {
    const own = parts.get(o.product_id ?? '')
    const units = own?.units ?? []
    const sub = subOptionOnOffer({ id: o.variant_id, price: o.price, sub_variants: (own?.subs ?? []).filter(s => s.variant_id === o.variant_id) }, units)
    const priced = sub?.price != null ? sub : null
    const [price, priceExGst] = [amount((priced ?? o).price), amount((priced ?? o).price_ex_gst)]
    return {
      pieces: smallestAmount(units, o.variant_id, sub?.id).pieces,
      subVariantId: priced?.id ?? null,
      price,
      priceExGst,
      cost: amount(o.cost),
      exRatio: price && priceExGst ? priceExGst / price : 1 / (1 + (Number(o.gst_percentage) || 0) / 100),
    }
  })
}
