import { amazonCanGroup, amazonOfferListing, amazonProductType, familyToAmazon, type AmazonListing } from '@/lib/channel-standard/amazon'
import { familyFromRow } from '@/lib/channel-standard/family'
import { prepareFamily } from '@/lib/channel-standard/prepare'
import type { ConversionRule } from '@/lib/channel-standard/types'

// Amazon SP-API listings for a product row (lib/merchant/product-fetch.ts), through the channel
// product standard (lib/channel-standard): sub-variants included, the theme from the product type's
// schema, unit images, and nothing invented (infra/docs/plans/CHANNEL_PRODUCT_STANDARD.md).

export type { AmazonListing }

const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || 'https://jeffistoress.com'

export interface AmazonMapOptions {
  rules?: ConversionRule[]
  /** The product type's variation themes; null or unset uses the long-standing defaults. */
  themes?: string[] | null
  gtinExempt?: boolean
  brandAllowed?: boolean
  /** Unit keys not to create (offered on an existing ASIN, or blocked). */
  skip?: Set<string>
}

/** Every create listing the standard makes for a product, blocked units included (the caller gates). */
export function productToAmazonListings(product: any, marketplaceId: string, opts: AmazonMapOptions = {}): AmazonListing[] {
  const family = familyFromRow(product)
  const prepared = prepareFamily(family, 'amazon', opts.rules ?? [], {
    brandAllowed: opts.brandAllowed ?? true,
    gtinExempt: !!opts.gtinExempt,
    canGroup: amazonCanGroup(opts.themes),
  })
  const productType = amazonProductType(prepared.family, prepared.rule)
  return familyToAmazon(prepared.family, prepared.plan, prepared.rule, { marketplaceId, productType, themes: opts.themes, gtinExempt: !!opts.gtinExempt }, opts.skip)
}

/** An offer on an existing ASIN for one variant (or the product itself). */
export function productToAmazonOfferListing(product: any, asin: string, marketplaceId: string, variant?: any): AmazonListing {
  const family = familyFromRow(product)
  const unit = family.units.find(u => (variant ? u.variantId === variant.id : true)) ?? family.units[0]
  return amazonOfferListing(family, unit, asin, marketplaceId)
}

// The product's canonical link (used by the status table / debugging).
export function productLink(product: any, sku?: string): string {
  const base = `${BASE_URL}/products/${product.slug}`
  return sku ? `${base}?sku=${encodeURIComponent(sku)}` : base
}
