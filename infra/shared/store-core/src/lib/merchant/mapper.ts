import { buildProductHighlights, buildProductDetails } from '@/lib/shared/google-merchant-helpers'
import { feedPrior } from '@/lib/catalog/prior-price-shared'
import { linkSku } from '@/lib/catalog/sub-option-on-offer'
import { gmcAgeGroup, gmcCondition, gmcGender, gmcMultipack } from '@/lib/merchant/attributes'
import { clipTitle, hasIdentifiers, listedPrices } from './item-rules'
import { itemLabels, type SalesVelocity } from './custom-labels'
import { FEED_SERVICE, INDIA_FEED, INDIA_PLAN, feedPrice, feedShipping, type FeedPlan } from './feed-target'

// Merchant API v1 ProductInput (products_v1). Attributes live under productAttributes; prices are
// {amountMicros, currencyCode}; the Content API channel/targetCountry become contentLanguage + feedLabel.
// Store text is English everywhere; the feed label is the store's country (India's below).
export const CONTENT_LANGUAGE = 'en'
export const FEED_LABEL = INDIA_FEED.feedLabel

export function buildOfferId(sku: string): string {
  return sku.replace(/[^a-zA-Z0-9_:.-]/g, '_')
}

export function toPrice(amount: number, currency: string = INDIA_FEED.currency): { amountMicros: string; currencyCode: string } {
  return feedPrice(amount, currency)
}

// India's items keep the free delivery line they have always carried.
function buildShipping(price: number) {
  return [{ country: INDIA_FEED.country, service: FEED_SERVICE, price: toPrice(price) }]
}

function buildAdditionalImages(product: any, primaryId?: string): Array<{ link: string }> {
  return (product.product_images || [])
    .filter((img: any) => img.id !== primaryId && img.image_url)
    .slice(0, 10)
    .map((img: any) => ({ link: img.image_url }))
}

function buildDetails(product: any): Array<{ sectionName: string; attributeName: string; attributeValue: string }> {
  return buildProductDetails(product).map(d => ({
    sectionName: d.section,
    attributeName: d.attribute,
    attributeValue: d.value,
  }))
}

function buildPrices(selling: number, mrp: number | null, prior: number | null | undefined, currency: string) {
  const { price, salePrice } = listedPrices(selling, mrp, prior)
  return {
    price: toPrice(price, currency),
    salePrice: salePrice != null ? toPrice(salePrice, currency) : undefined,
  }
}

const MAX_OFFER_ID = 50

// Problems Google would reject an item for that only the merchant can fix in the product data.
export function gmcItemProblem(item: any): string | null {
  const a = item.productAttributes || {}
  if (!a.title?.trim()) return 'Missing product name'
  if (!item.offerId) return 'Missing SKU'
  if (item.offerId.length > MAX_OFFER_ID) return `SKU is longer than ${MAX_OFFER_ID} characters`
  if (!a.imageLink) return 'Missing product image'
  if (!/^https?:\/\//i.test(a.imageLink)) return 'Product image is not a full http(s) URL'
  if (!(Number(a.price?.amountMicros) > 0)) return 'Missing or zero price'
  return null
}

const availability = (active: boolean, stockStatus: unknown) =>
  active && stockStatus !== 'Out of Stock' ? 'IN_STOCK' : 'OUT_OF_STOCK'

const gtins = (gtin: unknown) => (gtin ? [String(gtin)] : undefined)

const positive = (v: unknown) => (Number(v) > 0 ? v : null)

// baseUrl is the store's public origin (see catalogBaseUrl); links must match the site verified
// in Merchant Center. `velocity` (recent sales per SKU) adds the best seller / slow mover label.
// `plan` (loadFeedPlan) is the store's country and currency, India's when not given.
export function productToGmcItems(product: any, baseUrl: string, opts: { velocity?: SalesVelocity; plan?: FeedPlan } = {}): any[] {
  if (product.is_digital) return []
  const plan = opts.plan ?? INDIA_PLAN
  const { currency } = plan.target
  const base = baseUrl.replace(/\/+$/, '')
  const primaryImage = product.product_images?.find((img: any) => img.is_primary) || product.product_images?.[0]
  // product_media is the current gallery; product_images is the legacy fallback.
  const mediaUrls: string[] = Array.isArray(product.media_image_urls) ? product.media_image_urls.filter(Boolean) : []
  const imageLink = mediaUrls[0] || primaryImage?.image_url || ''
  const additionalImages = mediaUrls.length ? mediaUrls.slice(1, 11).map(link => ({ link })) : buildAdditionalImages(product, primaryImage?.id)
  const brandName = product.brands?.name || ''
  const description = (product.description || product.ai_description || product.short_description || product.name || '').slice(0, 5000)
  const highlights = buildProductHighlights(product)
  const details = buildDetails(product)
  const hasVariants = product.has_variants && product.product_variants?.length > 0
  const productActive = product.is_active !== false
  // Manufacturer part number: the MPN, else the brand's part number or model number.
  const mpn = product.mpn || product.brand_part_number || product.model_number

  const cogs = (cost: any) => {
    const n = Number(cost)
    return n > 0 ? toPrice(n, currency) : undefined
  }

  const input = (offerId: string, attributes: Record<string, unknown>) => ({
    offerId,
    contentLanguage: CONTENT_LANGUAGE,
    feedLabel: plan.target.feedLabel,
    productAttributes: { ...common, ...attributes },
  })

  // Abroad each item's own delivery line, priced by the store's zones; none when no zone can price it, so Merchant
  // Center falls back to the account's shipping settings.
  const delivery = (variant: any, price: number) => {
    if (!plan.abroad) return {}
    const line = feedShipping(plan, { product, variant, price })
    return { shipping: line ? [{ country: line.country, service: line.service, price: toPrice(line.price, currency) }] : undefined }
  }

  const common = {
    description,
    imageLink,
    additionalImageLinks: additionalImages.map(i => i.link),
    brand: brandName || undefined,
    gtins: gtins(product.gtin),
    mpn: mpn || undefined,
    identifierExists: hasIdentifiers(product.gtin, mpn, brandName),
    condition: gmcCondition(product).toUpperCase(),
    ageGroup: gmcAgeGroup(product).toUpperCase(),
    gender: gmcGender(product)?.toUpperCase(),
    color: product.color || undefined,
    material: product.material || undefined,
    multipack: gmcMultipack(product),
    shipping: plan.abroad ? undefined : buildShipping(0),
    productHighlights: highlights.length ? highlights : undefined,
    productDetails: details.length ? details : undefined,
    isBundle: !!product.is_bundle,
  }

  if (hasVariants) {
    return product.product_variants
      .filter((v: any) => v.price != null)
      .map((v: any) => {
        const mrp = v.mrp ? Number(v.mrp) : product.mrp ? Number(product.mrp) : null
        return input(buildOfferId(v.sku), {
          title: clipTitle(`${product.name} - ${v.variant_name}`),
          link: `${base}/products/${product.slug}?sku=${encodeURIComponent(linkSku(v))}`,
          ...buildPrices(Number(v.price), mrp, feedPrior(product, v.id), currency),
          ...delivery(v, Number(v.price)),
          availability: availability(productActive, v.stock_status),
          itemGroupId: buildOfferId(product.sku),
          size: v.variant_name || undefined,
          gtins: gtins(v.gtin || product.gtin),
          mpn: v.mpn || mpn || undefined,
          identifierExists: hasIdentifiers(v.gtin || product.gtin, v.mpn || mpn, brandName),
          costOfGoodsSold: cogs(v.cost_price ?? product.cost_price),
          ...itemLabels(
            {
              sku: v.sku,
              priceExTax: v.price_ex_gst ?? v.price,
              cost: positive(v.cost_price) ?? product.cost_price,
              stockStatus: productActive ? v.stock_status : 'Out of Stock',
              quantity: v.inventory_quantity,
              lowThreshold: product.low_stock_threshold,
              createdAt: product.created_at,
            },
            opts.velocity
          ),
        })
      })
  }

  const mrp = product.mrp ? Number(product.mrp) : null
  return [
    input(buildOfferId(product.sku), {
      title: clipTitle(product.name || ''),
      link: `${base}/products/${product.slug}`,
      ...buildPrices(Number(product.base_price), mrp, feedPrior(product), currency),
      ...delivery(null, Number(product.base_price)),
      availability: availability(productActive, product.stock_status),
      size: product.size || undefined,
      costOfGoodsSold: cogs(product.cost_price),
      ...itemLabels(
        {
          sku: product.sku,
          priceExTax: product.price_ex_gst ?? product.base_price,
          cost: product.cost_price,
          stockStatus: productActive ? product.stock_status : 'Out of Stock',
          quantity: product.inventory_quantity,
          lowThreshold: product.low_stock_threshold,
          createdAt: product.created_at,
        },
        opts.velocity
      ),
    }),
  ]
}
