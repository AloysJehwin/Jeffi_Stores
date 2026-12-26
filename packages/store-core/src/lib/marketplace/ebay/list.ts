import { loadProductGate } from '@/lib/channels/product-choice'
import { loadSellableUnits } from '../catalog-load'
import { EbayError, type EbayClient } from './client'
import { ebaySkuFor, publishListing, type EbaySiteSetup } from './listing'
import { sitePrice, type SitePriceRule } from './pricing'
import { saveListingRows, saveOfferRows, skuRows, typedPrices } from './store'
import { productInput } from './sync'

// One product on one eBay site, from what the store holds: only the units staff chose for eBay, each priced in the
// site's currency (a typed price wins over the rule). eBay's rows are kept; a refusal is kept in words on each option.

export interface ListResult {
  listingId: string | null
  warnings: string[]
  /** eBay's refusal in words, when it refused. */
  refused: string | null
}

export async function listOnSite(client: EbayClient, productId: string, s: EbaySiteSetup, price: { rate: number | null; rule?: SitePriceRule | null }): Promise<ListResult> {
  const [units, gate] = await Promise.all([loadSellableUnits('ebay', { productIds: [productId], images: true }), loadProductGate('ebay', [productId])])
  const chosen = units.filter(u => u.ourSku && gate.allows(u.productId, u.variantId, u.subVariantId))
  if (!chosen.length) throw new EbayError('Choose this product, or some of its options, for eBay before listing it.', 0)
  const typed = await typedPrices(s.site.id)
  const priced = (u: (typeof chosen)[number]) => {
    const t = typed.get(u.ourSku!)
    if (t != null) return { value: t, currency: s.site.currency }
    if (u.price == null) throw new EbayError(`${u.ourSku} has no price in the store.`, 0)
    if (!price.rate) throw new EbayError(`There is no exchange rate to ${s.site.currency} today; type a price for this site or try again later.`, 0)
    return { value: sitePrice({ storePrice: u.price, rate: price.rate, rule: price.rule }), currency: s.site.currency }
  }
  const input = productInput(chosen, priced)
  const known = await skuRows()
  const unitOf = new Map(chosen.map(u => [u.ourSku!, u]))
  try {
    const r = await publishListing(client, input, s, known)
    await saveOfferRows(r.rows.map(row => ({ ...row, productId, variantId: unitOf.get(row.ourSku)?.variantId, subVariantId: unitOf.get(row.ourSku)?.subVariantId, listingId: r.listingId, status: 'listed' as const, issues: r.warnings })))
    await saveListingRows(chosen.map(u => ({ productId, variantId: u.variantId, subVariantId: u.subVariantId, ourSku: u.ourSku!, listingId: r.listingId, price: u.price, issues: r.warnings })))
    return { listingId: r.listingId, warnings: r.warnings, refused: null }
  } catch (e) {
    if (!(e instanceof EbayError)) throw e
    const taken = new Set(known.map(k => k.ebaySku))
    await saveOfferRows(
      chosen.map(u => {
        const had = known.find(k => k.ourSku === u.ourSku && k.site === s.site.id)
        return { ourSku: u.ourSku!, site: s.site.id, ebaySku: had?.ebaySku ?? ebaySkuFor(u.ourSku!, s.site.id, taken), offerId: had?.offerId ?? null, productId, variantId: u.variantId, subVariantId: u.subVariantId, status: 'refused' as const, issues: [e.message] }
      })
    )
    await saveListingRows(chosen.map(u => ({ productId, variantId: u.variantId, subVariantId: u.subVariantId, ourSku: u.ourSku!, listingId: null, price: u.price, issues: [e.message] })))
    return { listingId: null, warnings: [], refused: e.message }
  }
}
