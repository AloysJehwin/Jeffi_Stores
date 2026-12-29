import type { SellableUnit } from '../catalog-load'
import type { EbayClient } from './client'
import type { EbayOptionInput, EbayProductInput, SkuRow } from './listing'
import { changedOnly, pushPriceQuantity, sitePrice, type PriceStockRow, type SitePriceRule } from './pricing'

// From the store's units to what eBay gets: a product with its options, and the price and stock rows of one site.
// Pure: the routes load units, the product gate, eBay's rows and the day's rate, and keep what eBay took.

export type UnitGate = (productId: string, variantId?: string | null, subVariantId?: string | null) => boolean

type Unit = Pick<SellableUnit, 'productId' | 'variantId' | 'subVariantId' | 'ourSku' | 'name' | 'size' | 'colour' | 'brand' | 'description' | 'shortDescription' | 'hsn' | 'gtin' | 'price' | 'quantity' | 'weightGrams' | 'lengthCm' | 'breadthCm' | 'heightCm' | 'attributes' | 'images'> & { details?: Record<string, string | null>; countryOfOrigin?: string | null; mpn?: string | null }

const stock = (q: number | null | undefined) => Math.max(0, Math.floor(Number(q) || 0))

/** One product's units (the product itself, or each option) as eBay's listing input, priced for a site. */
export function productInput<U extends Unit>(units: U[], price: (u: U) => { value: number; currency: string }): EbayProductInput {
  const first = units[0]
  const withOptions = units.length > 1 || !!(first.variantId || first.subVariantId)
  const options: EbayOptionInput[] = units
    .filter(u => u.ourSku)
    .map(u => ({
      ourSku: u.ourSku!,
      aspects: withOptions ? Object.fromEntries([['Size', u.size], ['Color', u.colour]].filter((e): e is [string, string] => !!e[1])) : {},
      quantity: stock(u.quantity),
      price: price(u),
      imageUrls: u.images,
    }))
  const dims = first.lengthCm && first.breadthCm && first.heightCm ? { length: first.lengthCm, width: first.breadthCm, height: first.heightCm } : null
  return {
    productId: first.productId,
    title: first.name,
    description: first.description || first.shortDescription || first.name,
    brand: first.brand,
    mpn: first.mpn ?? null,
    imageUrls: [...new Set(units.flatMap(u => u.images))],
    details: { ...first.attributes, ...(first.details ?? {}), Brand: first.brand, EAN: first.gtin },
    hsCode: first.hsn,
    originCountry: first.countryOfOrigin ?? null,
    weightKg: first.weightGrams ? first.weightGrams / 1000 : null,
    dimsCm: dims,
    options,
  }
}

export interface PriceStockPlan {
  rows: PriceStockRow[]
  /** Our SKUs not sent, with the reason in words. */
  held: { ourSku: string; reason: string }[]
}

/** The rows of one site: a unit the store no longer lists there goes to 0, a typed price wins over the rule,
 *  and only what differs from what eBay last took is sent. */
export function planPriceStock(input: {
  units: Unit[]
  rows: SkuRow[]
  site: string
  currency: string
  rate: number | null
  rule?: SitePriceRule | null
  typed?: Map<string, number>
  gate: UnitGate
  lastSent?: Map<string, { quantity?: number | null; price?: number | null }>
  /** Stock is the shared stock push's (it counts reserved units and the buffer): send prices, and 0 for a unit taken off. */
  pricesOnly?: boolean
}): PriceStockPlan {
  const bySku = new Map(input.units.filter(u => u.ourSku).map(u => [u.ourSku!, u]))
  const held: PriceStockPlan['held'] = []
  const rows: PriceStockRow[] = []
  for (const r of input.rows) {
    if (r.site !== input.site || !r.offerId) continue
    const u = bySku.get(r.ourSku)
    if (!u || !input.gate(u.productId, u.variantId, u.subVariantId)) {
      rows.push({ ebaySku: r.ebaySku, offerId: r.offerId, quantity: 0 })
      continue
    }
    const typed = input.typed?.get(r.ourSku) ?? null
    let price: PriceStockRow['price'] = null
    if (typed != null) price = { value: typed, currency: input.currency }
    else if (u.price != null && input.rate) price = { value: sitePrice({ storePrice: u.price, rate: input.rate, rule: input.rule, typed: null }), currency: input.currency }
    else held.push({ ourSku: r.ourSku, reason: u.price == null ? 'It has no price in the store.' : `There is no exchange rate to ${input.currency} today; its price on eBay stays as it was.` })
    if (input.pricesOnly) {
      if (price) rows.push({ ebaySku: r.ebaySku, offerId: r.offerId, price })
    } else rows.push({ ebaySku: r.ebaySku, offerId: r.offerId, quantity: stock(u.quantity), price })
  }
  return { rows: input.lastSent ? changedOnly(rows, input.lastSent) : rows, held }
}

/** Sends the rows and hands what eBay took to `record`; a refused row comes back with eBay's reason in words. */
export async function sendPriceStock(client: EbayClient, rows: PriceStockRow[], record: (taken: PriceStockRow[]) => Promise<void>) {
  if (!rows.length) return []
  const results = await pushPriceQuantity(client, rows)
  const ok = new Set(results.filter(r => r.ok).map(r => r.ebaySku))
  await record(rows.filter(r => ok.has(r.ebaySku)))
  return results
}
