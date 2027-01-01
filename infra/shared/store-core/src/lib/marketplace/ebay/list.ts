import { loadProductGate } from '@/lib/channels/product-choice'
import { loadSellableUnits } from '../catalog-load'
import { channelStockMode, ownNumbers, unitOf } from '@/lib/channels/channel-stock'
import { desiredQuantity, marketStockRows, planPush, stockSettings } from '../stock'
import { EbayError, type EbayClient } from './client'
import { ebaySkuFor, publishListing, type EbaySiteSetup, type SkuRow } from './listing'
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

async function chosenUnits(productId: string, images: boolean) {
  const [units, gate] = await Promise.all([loadSellableUnits('ebay', { productIds: [productId], images }), loadProductGate('ebay', [productId])])
  return units.filter(u => u.ourSku && gate.allows(u.productId, u.variantId, u.subVariantId))
}

/** Keeps a refusal in words on each chosen option of a product for one site. */
export async function refuseOnSite(productId: string, site: string, message: string, chosen?: Awaited<ReturnType<typeof chosenUnits>>, known?: SkuRow[]): Promise<void> {
  const units = chosen ?? (await chosenUnits(productId, false))
  const rows = known ?? (await skuRows())
  const taken = new Set(rows.map(k => k.ebaySku))
  await saveOfferRows(
    units.map(u => {
      const had = rows.find(k => k.ourSku === u.ourSku && k.site === site)
      return { ourSku: u.ourSku!, site, ebaySku: had?.ebaySku ?? ebaySkuFor(u.ourSku!, site, taken), offerId: had?.offerId ?? null, productId, variantId: u.variantId, subVariantId: u.subVariantId, status: 'refused' as const, issues: [message] }
    })
  )
  await saveListingRows(units.map(u => ({ productId, variantId: u.variantId, subVariantId: u.subVariantId, ourSku: u.ourSku!, listingId: null, price: u.price, issues: [message] })))
}

export async function listOnSite(client: EbayClient, productId: string, s: EbaySiteSetup, price: { rate: number | null; rule?: SitePriceRule | null }): Promise<ListResult> {
  const chosen = await chosenUnits(productId, true)
  if (!chosen.length) throw new EbayError('Choose this product, or some of its options, for eBay before listing it.', 0)
  const typed = await typedPrices(s.site.id)
  const priced = (u: (typeof chosen)[number]) => {
    const t = typed.get(u.ourSku!)
    if (t != null) return { value: t, currency: s.site.currency }
    if (u.price == null) throw new EbayError(`${u.ourSku} has no price in the store.`, 0)
    if (!price.rate) throw new EbayError(`There is no exchange rate to ${s.site.currency} today; type a price for this site or try again later.`, 0)
    return { value: sitePrice({ storePrice: u.price, rate: price.rate, rule: price.rule }), currency: s.site.currency }
  }
  // The same free stock the shared push sends (less reserved units and the buffer), so a new listing can't oversell.
  // A number of eBay's own (stock validation off) goes as it is.
  const { buffer } = await stockSettings('ebay')
  const own = (await channelStockMode()) === 'own' ? await ownNumbers('ebay', [productId]) : null
  const ownOf = (u: (typeof chosen)[number]) => own?.get(unitOf({ product_id: productId, variant_id: u.variantId, sub_variant_id: u.subVariantId }))
  const free = new Map(planPush(await marketStockRows('ebay', ''), buffer).map(p => [p.row.sku.toLowerCase(), p.qty]))
  const input = productInput(chosen.map(u => ({ ...u, quantity: free.get(u.ourSku!.toLowerCase()) ?? ownOf(u) ?? desiredQuantity(u.quantity, 0, buffer) })), priced)
  const known = await skuRows()
  const unitOf = new Map(chosen.map(u => [u.ourSku!, u]))
  try {
    const keep = async (row: SkuRow) => {
      const u = unitOf.get(row.ourSku)
      await saveOfferRows([{ ...row, productId, variantId: u?.variantId, subVariantId: u?.subVariantId, status: 'draft' }])
    }
    const r = await publishListing(client, input, s, known, keep)
    await saveOfferRows(r.rows.map(row => ({ ...row, productId, variantId: unitOf.get(row.ourSku)?.variantId, subVariantId: unitOf.get(row.ourSku)?.subVariantId, listingId: r.listingId, status: 'listed' as const, issues: r.warnings })))
    await saveListingRows(chosen.map(u => ({ productId, variantId: u.variantId, subVariantId: u.subVariantId, ourSku: u.ourSku!, listingId: r.listingId, price: u.price, issues: r.warnings })))
    return { listingId: r.listingId, warnings: r.warnings, refused: null }
  } catch (e) {
    if (!(e instanceof EbayError)) throw e
    await refuseOnSite(productId, s.site.id, e.message, chosen, known)
    return { listingId: null, warnings: [], refused: e.message }
  }
}
