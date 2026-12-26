import { queryMany } from '@/lib/shared/db'
import { attachPriorPrices } from '@/lib/catalog/prior-price'
import { asSmallestBuy, type BuyUnitRow } from '@/lib/catalog/smallest-buy'
import { withSubOptionOnOffer } from '@/lib/catalog/sub-option-on-offer'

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

/** The rows with the prices of the smallest amount. An option without a price of its own keeps none, so it stays out of a feed. */
export async function atSmallestBuy<T extends { id: string }>(rows: T[]): Promise<T[]> {
  if (!rows.length) return rows
  const found = (await queryMany<Parts>(PARTS_SQL, [[...new Set(rows.map(r => r.id))]])) ?? []
  const parts = new Map(found.map(f => [f.id, f]))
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
