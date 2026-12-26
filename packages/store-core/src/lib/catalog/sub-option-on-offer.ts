import { pickUnitPrice } from './pricing'
import { priorKey, type PriorPrice } from './prior-price-shared'
import { asSmallestBuy, smallestAmount, type BuyUnitRow } from './smallest-buy'

// A feed has one price, one stock state and one link for an option. One with sub-options can't be bought without choosing, so
// all three are of the same sub-option.

/**
 * The sub-option offered for option `v`: the cheapest in stock (what its pack costs), else the cheapest; undefined without one.
 * One without a price of its own costs what the option does, as in the cart.
 */
export function subOptionOnOffer(v: any, units: BuyUnitRow[]): any {
  const costs = (s: any) => Number(s.price ?? v.price) * smallestAmount(units, v.id, s.id).pieces
  const sold: any[] = (v.sub_variants ?? []).filter((s: any) => s.is_active !== false && costs(s) > 0)
  const inStock = sold.filter(s => s.stock_status !== 'Out of Stock')
  return (inStock.length ? inStock : sold).reduce((a, b) => (a && costs(a) <= costs(b) ? a : b), undefined)
}

/**
 * The product row with only that sub-option left in each option, which has its stock, and in `link_sku` its SKU.
 * asSmallestBuy() puts the price on the option.
 */
export function withSubOptionOnOffer<T>(product: T): T {
  const p = product as any
  if (!p.has_variants || !p.product_variants?.some((v: any) => v.sub_variants?.length)) return product
  const units: BuyUnitRow[] = p.product_units ?? []
  const prior: Record<string, PriorPrice> | undefined = p.prior_prices && { ...p.prior_prices }

  const product_variants = p.product_variants.map((v: any) => {
    const best = subOptionOnOffer(v, units)
    if (!best) return v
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

/**
 * What the smallest amount costs as the shop shows prices, for a link preview: of a product with options, the cheapest one's in
 * stock, else the cheapest one's. One without a price of its own costs what the product does, as in the cart.
 */
export function smallestBuyPrice(product: any, gstEnabled: boolean): number {
  const shown = (inclusive: any, exGst: any) => pickUnitPrice({ inclusive, exGst }, gstEnabled)
  if (product.has_variants && product.product_variants?.length) {
    const product_variants = product.product_variants.map((v: any) => (v.price == null ? { ...v, price: product.base_price, price_ex_gst: product.price_ex_gst } : v))
    const options: any[] = asSmallestBuy(withSubOptionOnOffer({ ...product, product_variants })).product_variants.filter((v: any) => shown(v.price, v.price_ex_gst) > 0)
    const inStock = options.filter(v => v.stock_status !== 'Out of Stock')
    if (options.length) return Math.min(...(inStock.length ? inStock : options).map(v => shown(v.price, v.price_ex_gst)))
  }
  const p = asSmallestBuy(product)
  return shown(p.base_price, p.price_ex_gst)
}
