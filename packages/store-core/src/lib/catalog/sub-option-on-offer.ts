import { priorKey, type PriorPrice } from './prior-price-shared'
import { smallestAmount, type BuyUnitRow } from './smallest-buy'

// A feed has one price, one stock state and one link for an option. One with sub-options can't be bought without choosing, so
// all three are of the same sub-option.

/**
 * The product row with one sub-option left in each option: the cheapest in stock (what its pack costs), else the cheapest. The
 * option has its stock, and in `link_sku` its SKU. One without a price of its own costs what the option does, as in the cart.
 * asSmallestBuy() puts the price on the option.
 */
export function withSubOptionOnOffer<T>(product: T): T {
  const p = product as any
  if (!p.has_variants || !p.product_variants?.some((v: any) => v.sub_variants?.length)) return product
  const units: BuyUnitRow[] = p.product_units ?? []
  const prior: Record<string, PriorPrice> | undefined = p.prior_prices && { ...p.prior_prices }

  const product_variants = p.product_variants.map((v: any) => {
    const costs = (s: any) => Number(s.price ?? v.price) * smallestAmount(units, v.id, s.id).pieces
    const sold: any[] = (v.sub_variants ?? []).filter((s: any) => s.is_active !== false && costs(s) > 0)
    const inStock = sold.filter(s => s.stock_status !== 'Out of Stock')
    const [first, ...rest] = inStock.length ? inStock : sold
    if (!first) return v
    const best = rest.reduce((a, b) => (costs(b) < costs(a) ? b : a), first)
    if (best.price == null && prior?.[priorKey(v.id)]) prior[priorKey(v.id, best.id)] = prior[priorKey(v.id)]
    return {
      ...v,
      sub_variants: [best.price == null ? { ...best, price: v.price, price_ex_gst: v.price_ex_gst } : best],
      stock_status: best.stock_status ?? v.stock_status,
      link_sku: best.sku || v.sku,
    }
  })
  return { ...p, product_variants, ...(prior && { prior_prices: prior }) }
}

/** The SKU that opens option `v` on the product page as a feed offers it. */
export const linkSku = (v: { sku: string; link_sku?: string }) => v.link_sku ?? v.sku
