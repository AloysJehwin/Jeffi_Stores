import { notFound, permanentRedirect } from 'next/navigation'
import { getProductPriorPrices } from '@/lib/catalog/prior-price'
import { rowPrior } from '@/lib/catalog/prior-price-shared'
import { getTranslations } from 'next-intl/server'
import Link from '@/components/i18n/LocaleLink'
import { renderPartsPage } from '@/components/visitor/site/code/parts/product/site-page'
import { cache } from 'react'
import type { Metadata } from 'next'
import { queryOne, queryMany } from '@/lib/shared/db'
import {
  VARIANT_MIN_PRICE_INCL_GST_SQL,
  VARIANT_MIN_PRICE_EX_GST_SQL,
  VARIANT_MIN_MRP_SQL,
  VARIANT_STOCK_TOTAL_SQL,
  PRIOR_PRICE_SQL,
  OPTION_ORDER_SQL,
  SUB_OPTION_ORDER_SQL,
} from '@/lib/queries'
import { getFeatureFlags, getStoreIdentity } from '@/lib/catalog/site-controls'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { pickUnitPrice } from '@/lib/catalog/pricing'
import ProductDetailClient from '@/components/visitor/ProductDetailClient'
import ProductPageParts from '@/components/visitor/site/code/parts/product/ProductPageParts'
import ProductSpecifications from '@/components/visitor/pdp/ProductSpecifications'
import ProductReviews from '@/components/visitor/ProductReviews'
import ProductCard from '@/components/visitor/ProductCard'
import TrackRecentlyViewed from '@/components/visitor/TrackRecentlyViewed'
import RecentlyViewed from '@/components/visitor/RecentlyViewed'
import FeaturedForYou from '@/components/visitor/FeaturedForYou'
import PdpCompareSection from '@/components/visitor/PdpCompareSection'
import ProductFeatures from '@/components/visitor/pdp/ProductFeatures'
import ProductDescriptionCard from '@/components/visitor/pdp/ProductDescriptionCard'
import { cardPropsFor } from '@/lib/catalog/product-cards'
import FrequentlyBoughtTogether from '@/components/visitor/pdp/FrequentlyBoughtTogether'
import CustomersAlsoViewed from '@/components/visitor/pdp/CustomersAlsoViewed'
import { getApprovedReviewSummary } from '@/lib/shared/review-summary'
import { PDP_REVIEWS_ID } from '@/components/visitor/pdp/pdp'
import { round2 } from '@/lib/catalog/gst'
import { requestLocalePath, storeAlternates } from '@/lib/i18n/alternates'
import { translatedLocalesOf } from '@/lib/i18n/content/translated-locales'
import { breadcrumbJsonLd, ldJson } from '@/lib/catalog/listing-seo'
import { siteOrigin } from '@/app-shell/site-origin'
import { loadProductFaqs, loadProductMedia, mediaStructuredData, resolveImageUrls, resolveMedia } from '@/lib/catalog/product-media'
import { loadProductAddons } from '@/lib/catalog/product-addons'
import ProductInfoSections, { faqJsonLd } from '@/components/visitor/pdp/ProductInfoSections'
import { itemConditionLd, productExtrasLd, returnPolicyLd } from '@/lib/catalog/product-jsonld'
import { minReturnDays } from '@/lib/legals/europe'
import { publicProduct } from '@/lib/catalog/public-product'
import { cachedProductPage } from '@/lib/catalog/catalog-cache'
import { BRAND_DEFAULTS_SQL, withBrandDefaults } from '@/lib/catalog/catalog-defaults'
import { contentLocaleForRequest } from '@/lib/i18n/content/overlay'
import { linkSlugs, localizeProductCards, localizeProductPage } from '@/lib/i18n/content/entities/catalog-read'
import { decodeSlugParam, localizedSlugs, slugPath, slugPaths, sourceSlugFor, withSearch } from '@/lib/i18n/content/entities/catalog-slugs'
import { ownerRibbon } from '@/lib/catalog/ribbon'
import { unitDefaultOrderSql } from '@jeffi/api-contracts/src/selling-units'

const gstFlag = async () => (await getFeatureFlags()).gstEnabled

// The cached row is the source text; the visitor's language is laid over it per request. A translated (or old) slug
// finds the product too; the page then redirects to the slug of the request's language.
const getProductBySlug = cache(async (param: string) => {
  const slug = decodeSlugParam(param)
  const load = (s: string) => cachedProductPage(s, gstFlag, gst => loadProduct(s, gst))
  let row = await load(slug)
  if (!row) {
    const source = await sourceSlugFor('product', slug)
    row = source && source !== slug ? await load(source) : null
  }
  if (!row) return null
  const product = await localizeProductPage(row, await contentLocaleForRequest())
  return product && { ...product, source_slug: row.slug as string }
})

/** The product's path in each language: its own slug where it has one. */
async function productPaths(product: { id: string; source_slug: string }) {
  return slugPaths('/products', product.source_slug, await localizedSlugs('product', product.id))
}

async function loadProduct(slug: string, gst?: boolean) {
  const product = await getProductRowBySlug(slug, gst)
  if (!product) return product
  // product_media drives the gallery (every kind, variant / sub-variant inheritance); FAQs show below.
  const [media, faqs, addons, prior_prices] = await Promise.all([
    loadProductMedia(product.id),
    loadProductFaqs(product.id, { publishedOnly: true }),
    loadProductAddons(product.id, { activeOnly: true }),
    getProductPriorPrices(product.id),
  ])
  return { ...publicProduct(withBrandDefaults(product)), media, faqs, addons, prior_prices }
}

async function getProductRowBySlug(slug: string, gst?: boolean) {
  const gstEnabled = gst ?? (await gstFlag())
  const MIN_PRICE_SQL = gstEnabled ? VARIANT_MIN_PRICE_INCL_GST_SQL : VARIANT_MIN_PRICE_EX_GST_SQL
  return queryOne(
    `
    SELECT p.*,
      ${BRAND_DEFAULTS_SQL},
      json_build_object('id', c.id, 'name', c.name, 'slug', c.slug,
        'return_allowed',          COALESCE(c.return_allowed,          pc.return_allowed),
        'return_window_days',      COALESCE(c.return_window_days,      pc.return_window_days),
        'replacement_allowed',     COALESCE(c.replacement_allowed,     pc.replacement_allowed),
        'replacement_window_days', COALESCE(c.replacement_window_days, pc.replacement_window_days),
        'parent_id', pc.id, 'parent_name', pc.name, 'parent_slug', pc.slug
      ) AS categories,
      json_build_object('id', b.id, 'name', b.name, 'slug', b.slug,
        'return_allowed', b.return_allowed, 'return_window_days', b.return_window_days,
        'replacement_allowed', b.replacement_allowed, 'replacement_window_days', b.replacement_window_days
      ) AS brands,
      COALESCE(
        (SELECT json_agg(pi ORDER BY pi.display_order)
         FROM product_images pi WHERE pi.product_id = p.id),
        '[]'::json
      ) AS product_images,
      COALESCE(
        (SELECT json_agg(
           jsonb_build_object(
             'id', pv.id, 'variant_name', pv.variant_name, 'sku', pv.sku,
             'price', pv.price, 'mrp', pv.mrp, 'price_ex_gst', pv.price_ex_gst,
             'stock_status', pv.stock_status,
             'pricing_type', pv.pricing_type, 'unit', pv.unit, 'numeric_value', pv.numeric_value,
             'sub_variant_type', pv.sub_variant_type,
             'variant_type', pv.variant_type,
             'extra_delivery_days', pv.extra_delivery_days, 'extra_delivery_charge', pv.extra_delivery_charge,
             'variant_images', COALESCE(
               (SELECT json_agg(vi ORDER BY vi.display_order)
                FROM variant_images vi WHERE vi.variant_id = pv.id),
               '[]'::json
             ),
             'sub_variants', COALESCE(
               (SELECT json_agg(sv ORDER BY ${SUB_OPTION_ORDER_SQL})
                FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true),
               '[]'::json
             )
           ) ORDER BY ${OPTION_ORDER_SQL}
         )
         FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true),
        '[]'::json
      ) AS product_variants,
      ${MIN_PRICE_SQL} AS variant_min_price,
      ${VARIANT_MIN_MRP_SQL} AS variant_min_mrp, ${PRIOR_PRICE_SQL} AS prior_price,
      ${VARIANT_STOCK_TOTAL_SQL} AS variant_stock_total,
      COALESCE(
        (SELECT json_agg(
           json_build_object(
             'id', pu.id, 'variant_id', pu.variant_id, 'sub_variant_id', pu.sub_variant_id, 'unit', pu.unit,
             'factor', pu.factor, 'is_base', pu.is_base,
             'is_purchase_default', pu.is_purchase_default, 'display_label', pu.display_label,
             'dimension', pu.dimension, 'min_qty', pu.min_qty, 'max_qty', pu.max_qty, 'qty_step', pu.qty_step
           ) ORDER BY ${unitDefaultOrderSql('pu')}
         )
         FROM product_units pu WHERE pu.product_id = p.id
        ),
        '[]'::json
      ) AS product_units
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN categories pc ON c.parent_category_id = pc.id
    LEFT JOIN brands b ON p.brand_id = b.id
    WHERE p.slug = $1 AND p.is_active = true
  `,
    [slug]
  )
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const [product, identity, region] = await Promise.all([getProductBySlug(slug), getStoreIdentity(), getStoreRegion()])
  const t = await getTranslations('storefront.product.meta')
  if (!product) return { title: t('notFound') }

  const { gstEnabled } = await getFeatureFlags()
  const primaryImage = product.product_images?.find((img: any) => img.is_primary) || product.product_images?.[0]
  const displayPrice =
    product.has_variants && product.variant_min_price
      ? product.variant_min_price
      : pickUnitPrice({ inclusive: product.base_price || 0, exGst: product.price_ex_gst }, gstEnabled)
  const description = product.description?.slice(0, 160) || t('description', { name: product.name, store: identity.name })
  const [paths, translated] = await Promise.all([productPaths(product), translatedLocalesOf('product', product.id)])
  const alternates = await storeAlternates(slugPath('/products', product.source_slug), paths, translated)

  return {
    title: `${product.name} | ${identity.name}`,
    alternates,
    description,
    openGraph: {
      title: product.name,
      description,
      url: alternates.canonical,
      images: primaryImage ? [{ url: primaryImage.image_url, alt: product.name }] : [],
      type: 'website',
    },
    other: {
      'product:price:amount': String(Number(displayPrice)),
      'product:price:currency': region.currency,
    },
  }
}

function buildProductJsonLd(product: any, baseUrl: string, currency: string, country: string) {
  const fromMedia = resolveImageUrls(product.media ?? [])
  const images = fromMedia.length ? fromMedia : (product.product_images || []).map((img: any) => img.image_url)
  const subjectOf = mediaStructuredData(resolveMedia(product.media ?? []), product.name, product.description)
  const hasVariants = product.has_variants && product.product_variants?.length > 0
  const itemCondition = itemConditionLd(product)
  const returns = returnPolicyLd(product, country, minReturnDays(country))

  const offers = hasVariants
    ? product.product_variants.map((v: any) => {
        const price = v.price
        return {
          '@type': 'Offer',
          name: v.variant_name,
          sku: v.sku,
          ...(v.mpn && { mpn: v.mpn }),
          ...(v.gtin && { gtin: v.gtin }),
          price: price != null ? Number(price) : undefined,
          priceCurrency: currency,
          availability:
            v.stock_status !== 'Out of Stock' ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          itemCondition,
          ...(returns && { hasMerchantReturnPolicy: returns }),
          url: `${baseUrl}${slugPath('/products', product.source_slug ?? product.slug)}?sku=${encodeURIComponent(v.sku)}`,
        }
      })
    : [
        {
          '@type': 'Offer',
          sku: product.sku,
          price: Number(product.base_price),
          priceCurrency: currency,
          availability:
            product.stock_status !== 'Out of Stock' ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          itemCondition,
          ...(returns && { hasMerchantReturnPolicy: returns }),
          url: `${baseUrl}${slugPath('/products', product.source_slug ?? product.slug)}`,
        },
      ]

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.description || product.short_description || undefined,
    sku: product.sku,
    ...(product.mpn && { mpn: product.mpn }),
    ...(product.gtin && { gtin: product.gtin }),
    image: images.length > 0 ? images : undefined,
    ...(product.brands && { brand: { '@type': 'Brand', name: product.brands.name } }),
    ...(product.categories && { category: product.categories.name }),
    ...productExtrasLd(product),
    offers: hasVariants ? { '@type': 'AggregateOffer', offerCount: offers.length, offers } : offers[0],
    ...(subjectOf.length > 0 && { subjectOf }),
  }
}

const DIMENSION_SUFFIX =
  /[\s\-]+(M\d+(\.\d+)?|[A-Z]?\d+(\.\d+)?[A-Z]*|[A-Z]{1,3}\d+(\.\d+)?)(\s+(M\d+(\.\d+)?|[A-Z]{1,3}\d+(\.\d+)?|[\d.]+[A-Z]*))*\s*$/i

function nameStem(name: string): string {
  return name.trim().replace(DIMENSION_SUFFIX, '').toLowerCase().trim()
}

function deduplicateByNameStem(products: any[], excludeStem: string): any[] {
  const seen = new Set<string>([excludeStem])
  const result: any[] = []
  for (const p of products) {
    const stem = nameStem(p.name)
    if (!seen.has(stem)) {
      seen.add(stem)
      result.push(p)
    }
  }
  return result
}

async function getRelatedProducts(productId: string, categoryId: string, productName: string) {
  const { gstEnabled } = await getFeatureFlags()
  const MIN_PRICE_SQL = gstEnabled ? VARIANT_MIN_PRICE_INCL_GST_SQL : VARIANT_MIN_PRICE_EX_GST_SQL
  const cols = `
    p.*,
    json_build_object('id', c.id, 'name', c.name, 'slug', c.slug) AS categories,
    json_build_object('id', b.id, 'name', b.name) AS brands,
    COALESCE(
      (SELECT json_agg(pi ORDER BY pi.display_order)
       FROM product_images pi WHERE pi.product_id = p.id),
      '[]'::json
    ) AS product_images,
    ${VARIANT_STOCK_TOTAL_SQL} AS variant_stock_total,
    ${MIN_PRICE_SQL} AS variant_min_price,
    ${VARIANT_MIN_MRP_SQL} AS variant_min_mrp, ${PRIOR_PRICE_SQL} AS prior_price
  `

  // Picks read id, name and category only; the card columns run subqueries per row, so only the picked load them.
  const cards = async (picked: any[]) => {
    const ids = picked.map(p => p.id)
    if (!ids.length) return []
    const rows = await queryMany(
      `
      SELECT ${cols}
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN brands b ON p.brand_id = b.id
      WHERE p.id = ANY($1::uuid[])
    `,
      [ids]
    )
    const byId = new Map(rows.map((r: any) => [r.id, r]))
    return ids.map(id => byId.get(id)).filter(Boolean)
  }

  const currentStem = nameStem(productName)

  const parentRow = await queryMany(`SELECT parent_category_id FROM categories WHERE id = $1`, [categoryId])
  const parentId = parentRow[0]?.parent_category_id

  if (!parentId) {
    const sameCatRaw = await queryMany(
      `
      SELECT p.id, p.name
      FROM products p
      WHERE p.category_id = $1 AND p.is_active = true AND p.id != $2
      LIMIT 20
    `,
      [categoryId, productId]
    )
    return cards(deduplicateByNameStem(sameCatRaw, currentStem).slice(0, 4))
  }

  const onePer = await queryMany(
    `
    SELECT DISTINCT ON (p.category_id) p.id, p.name, p.category_id
    FROM products p
    JOIN categories c ON p.category_id = c.id
    WHERE c.parent_category_id = $1
      AND p.is_active = true
      AND p.id != $2
    ORDER BY p.category_id, RANDOM()
  `,
    [parentId, productId]
  )

  const currentCatFirst = [
    ...onePer.filter((p: any) => p.category_id === categoryId),
    ...onePer.filter((p: any) => p.category_id !== categoryId),
  ]

  const deduped = deduplicateByNameStem(currentCatFirst, currentStem)

  if (deduped.length >= 4) return cards(deduped.slice(0, 4))

  const seenIds = new Set<string>([productId, ...deduped.map((p: any) => p.id)])
  const seenStems = new Set<string>([currentStem, ...deduped.map((p: any) => nameStem(p.name))])
  const needed = 4 - deduped.length
  const idList = [...seenIds].map((_, i) => `$${i + 2}`).join(', ')

  const fillRaw = await queryMany(
    `
    SELECT p.id, p.name
    FROM products p
    JOIN categories c ON p.category_id = c.id
    WHERE c.parent_category_id = $1
      AND p.is_active = true
      AND p.id NOT IN (${idList})
    ORDER BY RANDOM()
    LIMIT ${needed * 3}
  `,
    [parentId, ...[...seenIds]]
  )

  const fill: any[] = []
  for (const p of fillRaw) {
    const stem = nameStem(p.name)
    if (!seenStems.has(stem)) {
      seenStems.add(stem)
      fill.push(p)
      if (fill.length >= needed) break
    }
  }

  if (deduped.length + fill.length >= 4) return cards([...deduped, ...fill].slice(0, 4))

  const allIds = new Set<string>([productId, ...deduped.map((p: any) => p.id), ...fill.map((p: any) => p.id)])
  const allIdList = [...allIds].map((_, i) => `$${i + 2}`).join(', ')
  const stillNeeded = 4 - deduped.length - fill.length

  const extraRaw = await queryMany(
    `
    SELECT p.id, p.name
    FROM products p
    JOIN categories c ON p.category_id = c.id
    WHERE c.parent_category_id = $1
      AND p.is_active = true
      AND p.id NOT IN (${allIdList})
    ORDER BY RANDOM()
    LIMIT ${stillNeeded}
  `,
    [parentId, ...[...allIds]]
  )

  return cards([...deduped, ...fill, ...extraRaw].slice(0, 4))
}

export default async function ProductDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const { slug } = await params
  const resolvedSearchParams = await searchParams
  const product = await getProductBySlug(slug)

  if (!product) {
    notFound()
  }
  // Reached by another language's slug, an old one or the store's own: one URL per language.
  if (product.slug !== decodeSlugParam(slug)) {
    permanentRedirect(await requestLocalePath(withSearch(slugPath('/products', product.slug), resolvedSearchParams)))
  }

  const { gstEnabled } = await getFeatureFlags()
  const locale = await contentLocaleForRequest()

  const [relatedProducts, deliverySettings, reviewSummary, region] = await Promise.all([
    getRelatedProducts(product.id, product.category_id, product.name).then(rows => localizeProductCards(rows, locale)),
    // Use the authoritative delivery setting (same one checkout uses), not the
    // stale separate 'free_shipping_threshold' key.
    (await import('@/lib/shipping/delivery-settings')).getDeliverySettings(),
    getApprovedReviewSummary(product.id),
    getStoreRegion(),
  ])
  const freeShippingThreshold = deliverySettings.freeThreshold
  const jsonLd = buildProductJsonLd(product, await siteOrigin(), region.currency, region.country)
  const faqLd = faqJsonLd(product.faqs ?? [])
  const cat = product.categories?.id ? product.categories : null
  // Breadcrumb links use each category's slug in the visitor's language; the row keeps the store's (a filter value).
  const catSlugs = await linkSlugs('category', [{ id: cat?.id, slug: cat?.slug }, { id: cat?.parent_id, slug: cat?.parent_slug }], locale)
  const catPath = (id: unknown, slug: string) => slugPath('/categories', catSlugs.get(String(id)) ?? slug)
  const t = await getTranslations('storefront.product')
  const crumbLd = await breadcrumbJsonLd([
    { name: t('breadcrumb.home'), path: '/' },
    { name: t('breadcrumb.products'), path: '/products' },
    ...(cat?.parent_slug ? [{ name: cat.parent_name, path: catPath(cat.parent_id, cat.parent_slug) }] : []),
    ...(cat ? [{ name: cat.name, path: catPath(cat.id, cat.slug) }] : []),
    { name: product.name },
  ])
  const skuParam = typeof resolvedSearchParams.sku === 'string' ? resolvedSearchParams.sku : undefined

  const primaryImage = product.product_images?.find((img: any) => img.is_primary) || product.product_images?.[0]
  const hasVariants = product.has_variants && product.product_variants?.length > 0
  const displayPrice =
    hasVariants && product.variant_min_price
      ? product.variant_min_price
      : pickUnitPrice({ inclusive: product.base_price || 0, exGst: product.price_ex_gst }, gstEnabled)
  const rawMrp = product.mrp ? Number(product.mrp) : product.variant_min_mrp ? Number(product.variant_min_mrp) : null
  // When GST is off, displayPrice is ex-GST. Rebase the (inclusive) MRP to the same
  // ex-GST basis before computing the discount and before passing it to any card so the
  // discount % and struck-through MRP stay consistent with the shown price.
  const gstRate = Number(product.gst_percentage ?? 0)
  const mrp = !gstEnabled && rawMrp != null && gstRate > 0 ? round2(rawMrp / (1 + gstRate / 100)) : rawMrp
  const mrpDiscount = mrp && mrp > Number(displayPrice) ? Math.round(((mrp - Number(displayPrice)) / mrp) * 100) : 0

  // The product's working part. With a Site Builder product page it is the page's `product_main` block, with the
  // store's own blocks around it; otherwise it is the page.
  const main = (
        <div className="container mx-auto px-4 pt-4 sm:pt-6 lg:pt-8 pb-20">
          {/* Product Details */}
          <div className="bg-surface-elevated rounded-lg shadow-sm border border-border-default overflow-hidden mb-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 lg:gap-8 p-4 sm:p-6 lg:p-8 lg:items-start">
              <ProductDetailClient />
            </div>
          </div>

          <FrequentlyBoughtTogether
            current={cardPropsFor([product], gstEnabled)[0]}
            launchDate={product.launch_date}
            discontinueDate={product.discontinue_date}
          />

          <ProductSpecifications product={product} />

          <ProductInfoSections product={product} faqs={product.faqs} />
          {faqLd && (
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd).replace(/</g, '\\u003c') }} />
          )}

          {/* Features & Use Cases (AI-enriched) */}
          <ProductFeatures product={product} />

          {/* Inline Compare Section */}
          {relatedProducts.length >= 1 &&
            (() => {
              const primaryImage =
                product.product_images?.find((img: any) => img.is_primary) || product.product_images?.[0]
              const displayPrice =
                product.has_variants && product.variant_min_price
                  ? Number(product.variant_min_price)
                  : Number(pickUnitPrice({ inclusive: product.base_price, exGst: product.price_ex_gst }, gstEnabled))
              const rawMrp = product.mrp
                ? Number(product.mrp)
                : product.variant_min_mrp
                  ? Number(product.variant_min_mrp)
                  : null
              // When GST is off, displayPrice is ex-GST — rebase the inclusive MRP to match.
              const gstRate = Number(product.gst_percentage ?? 0)
              const mrp = !gstEnabled && rawMrp != null && gstRate > 0 ? round2(rawMrp / (1 + gstRate / 100)) : rawMrp
              return (
                <PdpCompareSection
                  currentProduct={{
                    id: product.id,
                    name: product.name,
                    slug: product.slug,
                    price: displayPrice,
                    mrp,
                    prior: rowPrior(product, gstEnabled, displayPrice),
                    image: primaryImage?.thumbnail_url || primaryImage?.image_url || null,
                    brandName: product.brands?.name || null,
                    categoryId: product.category_id || null,
                    material: product.material ?? null,
                    finish: product.finish ?? null,
                    variant_type: product.variant_type ?? null,
                    condition: product.condition ?? null,
                    color: product.color ?? null,
                    weight: product.weight ?? null,
                    weight_unit: product.weight_unit ?? null,
                    net_weight_grams: product.net_weight_grams ?? null,
                    volume_ml: product.volume_ml ?? null,
                    country_of_origin: product.country_of_origin ?? null,
                    warranty_months: product.warranty_months ?? null,
                    warranty_type: product.warranty_type ?? null,
                    compliance_standard: product.compliance_standard ?? null,
                    safety_rating: product.safety_rating ?? null,
                    certifications: (product.certifications as string[] | null) ?? null,
                    fragile: product.fragile ?? null,
                    hazardous: product.hazardous ?? null,
                    flammable: product.flammable ?? null,
                    hsn_code: product.hsn_code ?? null,
                    gst_percentage: product.gst_percentage ?? null,
                  }}
                  relatedProducts={relatedProducts.slice(0, 2).map((rp: any) => {
                    const rImg = rp.product_images?.find((img: any) => img.is_primary) || rp.product_images?.[0]
                    const rPrice =
                      rp.has_variants && rp.variant_min_price
                        ? Number(rp.variant_min_price)
                        : Number(pickUnitPrice({ inclusive: rp.base_price, exGst: rp.price_ex_gst }, gstEnabled))
                    const rRawMrp = rp.mrp ? Number(rp.mrp) : rp.variant_min_mrp ? Number(rp.variant_min_mrp) : null
                    // When GST is off, rPrice is ex-GST — rebase the inclusive MRP to match.
                    const rGstRate = Number(rp.gst_percentage ?? 0)
                    const rMrp =
                      !gstEnabled && rRawMrp != null && rGstRate > 0 ? round2(rRawMrp / (1 + rGstRate / 100)) : rRawMrp
                    return {
                      id: rp.id,
                      name: rp.name,
                      slug: rp.slug,
                      price: rPrice,
                      mrp: rMrp,
                      prior: rowPrior(rp, gstEnabled, rPrice),
                      image: rImg?.thumbnail_url || rImg?.image_url || null,
                      brandName: rp.brands?.name || null,
                      categoryId: rp.category_id || null,
                      material: rp.material ?? null,
                      finish: rp.finish ?? null,
                      variant_type: rp.variant_type ?? null,
                      condition: rp.condition ?? null,
                      color: rp.color ?? null,
                      weight: rp.weight ?? null,
                      weight_unit: rp.weight_unit ?? null,
                      net_weight_grams: rp.net_weight_grams ?? null,
                      volume_ml: rp.volume_ml ?? null,
                      country_of_origin: rp.country_of_origin ?? null,
                      warranty_months: rp.warranty_months ?? null,
                      warranty_type: rp.warranty_type ?? null,
                      compliance_standard: rp.compliance_standard ?? null,
                      safety_rating: rp.safety_rating ?? null,
                      certifications: (rp.certifications as string[] | null) ?? null,
                      fragile: rp.fragile ?? null,
                      hazardous: rp.hazardous ?? null,
                      flammable: rp.flammable ?? null,
                      hsn_code: rp.hsn_code ?? null,
                      gst_percentage: rp.gst_percentage ?? null,
                    }
                  })}
                />
              )
            })()}

          {/* Description */}
          <ProductDescriptionCard product={product} />

          {/* Product Reviews */}
          <div id={PDP_REVIEWS_ID} className="scroll-mt-16 lg:scroll-mt-20">
            <ProductReviews productId={product.id} productName={product.name} />
          </div>

          <CustomersAlsoViewed productId={product.id} />

          {/* Recently Viewed */}
          <RecentlyViewed excludeId={product.id} minItems={2} />

          {/* Personalised picks */}
          <FeaturedForYou />

          {/* Related Products */}
          {relatedProducts.length >= 4 && (
            <div className="mt-10">
              <h2 className="text-2xl font-bold text-foreground mb-6">{t('related')}</h2>
              <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {relatedProducts.map((relatedProduct: any) => {
                  const relatedPrimaryImage =
                    relatedProduct.product_images?.find((img: any) => img.is_primary) ||
                    relatedProduct.product_images?.[0]
                  const relatedHasVariants = relatedProduct.has_variants
                  const relatedDisplayPrice =
                    relatedHasVariants && relatedProduct.variant_min_price
                      ? Number(relatedProduct.variant_min_price)
                      : Number(
                          pickUnitPrice(
                            { inclusive: relatedProduct.base_price, exGst: relatedProduct.price_ex_gst },
                            gstEnabled
                          )
                        )
                  const relatedRawMrp = relatedProduct.mrp
                    ? Number(relatedProduct.mrp)
                    : relatedProduct.variant_min_mrp
                      ? Number(relatedProduct.variant_min_mrp)
                      : null
                  // When GST is off, displayPrice is ex-GST. Rebase the (inclusive) MRP to the
                  // same ex-GST basis before computing the discount so the % and struck-through
                  // MRP stay consistent with the shown price.
                  const relatedGstRate = Number(relatedProduct.gst_percentage ?? 0)
                  const relatedMrp =
                    !gstEnabled && relatedRawMrp != null && relatedGstRate > 0
                      ? round2(relatedRawMrp / (1 + relatedGstRate / 100))
                      : relatedRawMrp
                  const relatedMrpDiscount =
                    relatedMrp && relatedMrp > relatedDisplayPrice
                      ? Math.round(((relatedMrp - relatedDisplayPrice) / relatedMrp) * 100)
                      : 0
                  const relatedStock = relatedHasVariants
                    ? Number(relatedProduct.variant_stock_total ?? 0)
                    : relatedProduct.stock_status !== 'Out of Stock'
                      ? 1
                      : 0

                  return (
                    <ProductCard
                      key={relatedProduct.id}
                      id={relatedProduct.id}
                      name={relatedProduct.name}
                      slug={relatedProduct.slug}
                      hasVariants={relatedHasVariants}
                      displayPrice={relatedDisplayPrice}
                      mrp={relatedMrp}
                      mrpDiscount={relatedMrpDiscount}
                      priorPrice={rowPrior(relatedProduct, gstEnabled, relatedDisplayPrice)}
                      effectiveStock={relatedStock}
                      isDigital={!!relatedProduct.is_digital}
                      primaryImage={relatedPrimaryImage || null}
                      brandName={relatedProduct.brands?.name || null}
                      categoryName={relatedProduct.categories?.name || null}
                      discountPct={Number(relatedProduct.discount_pct ?? 0)}
                      extraDeliveryDays={Number(relatedProduct.extra_delivery_days ?? 0)}
                      handlingDays={Number(relatedProduct.handling_days ?? 2)}
                      ribbon={ownerRibbon(relatedProduct)}
                    />
                  )
                })}
              </div>
            </div>
          )}
        </div>
  )
  const param = (k: string) => (typeof resolvedSearchParams[k] === 'string' ? (resolvedSearchParams[k] as string) : undefined)
  // An AI product page that places AddToCart works from the parts alone; otherwise the details render as its core block.
  const { site, parts } = await renderPartsPage({ audience: 'store', page: 'product' }, { preview: param('preview'), layout: param('layout') }, 'product_main', main, ['AddToCart'])

  return (
    <div className="bg-surface min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(crumbLd) }} />
      <TrackRecentlyViewed
        id={product.id}
        name={product.name}
        slug={product.slug}
        price={Number(displayPrice)}
        mrp={mrp}
        prior={rowPrior(product, gstEnabled, Number(displayPrice))}
        brand={product.brands?.name || null}
        inStock={
          product.has_variants ? Number(product.variant_stock_total ?? 0) > 0 : product.stock_status !== 'Out of Stock'
        }
        digital={!!product.is_digital}
        image={primaryImage?.thumbnail_url || primaryImage?.image_url || null}
        ribbon={ownerRibbon(product)}
      />
      {/* Breadcrumb */}
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4">
          <nav className="flex items-center gap-2 text-sm">
            <Link href="/" className="text-foreground-muted hover:text-accent-500 whitespace-nowrap">
              {t('breadcrumb.home')}
            </Link>
            <span className="text-foreground-muted">/</span>
            <Link href="/products" className="text-foreground-muted hover:text-accent-500 whitespace-nowrap">
              {t('breadcrumb.products')}
            </Link>
            {cat?.parent_slug && (
              <>
                <span className="text-foreground-muted hidden sm:inline">/</span>
                <Link
                  href={catPath(cat.parent_id, cat.parent_slug)}
                  className="text-foreground-muted hover:text-accent-500 whitespace-nowrap hidden sm:inline"
                >
                  {cat.parent_name}
                </Link>
              </>
            )}
            {product.categories && (
              <>
                <span className="text-foreground-muted">/</span>
                <Link
                  href={catPath(product.categories.id, product.categories.slug)}
                  className="text-foreground-muted hover:text-accent-500 whitespace-nowrap hidden sm:inline"
                >
                  {product.categories.name}
                </Link>
                <span className="text-foreground-muted sm:hidden">...</span>
              </>
            )}
            <span className="text-foreground-muted hidden sm:inline">/</span>
            <span className="text-foreground font-medium truncate hidden sm:inline">{product.name}</span>
          </nav>
        </div>
      </div>

      {/* One provider for the page: the built-in details and a Site Builder page's product parts share its state. */}
      <ProductPageParts
        product={product}
        initialSkuParam={skuParam}
        freeShippingThreshold={freeShippingThreshold}
        reviewSummary={reviewSummary}
        related={relatedProducts}
        gstEnabled={gstEnabled}
        addonsPlaced={!!site && !!parts?.has('ProductAddons')}
      >
        {site ?? main}
      </ProductPageParts>
    </div>
  )
}
