export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { headers } from 'next/headers'
import Link from 'next/link'
import { cache } from 'react'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { queryOne, queryMany } from '@/lib/shared/db'
import {
  VARIANT_MIN_PRICE_INCL_GST_SQL,
  VARIANT_MIN_PRICE_EX_GST_SQL,
  VARIANT_MIN_MRP_SQL,
  VARIANT_STOCK_TOTAL_SQL,
} from '@/lib/queries'
import { mrpDiscountPct, pickUnitPrice } from '@/lib/catalog/pricing'
import { getFeatureFlags, getStoreIdentity } from '@/lib/catalog/site-controls'
import { getAppRegion } from '@/lib/i18n/store-formatters'
import { bp } from '@/lib/shared/business-path'
import ProductDetailClient from '@/components/business/ProductDetailClient'
import ProductSpecifications from '@/components/visitor/pdp/ProductSpecifications'
import ProductReviews from '@/components/visitor/ProductReviews'
import ProductCard from '@/components/business/ProductCard'
import TrackRecentlyViewed from '@/components/visitor/TrackRecentlyViewed'
import RecentlyViewed from '@/components/visitor/RecentlyViewed'
import FeaturedForYou from '@/components/visitor/FeaturedForYou'
import PdpCompareSection from '@/components/visitor/PdpCompareSection'
import ProductPitchLine from '@/components/storefront-ai/ProductPitchLine'
import { round2 } from '@/lib/catalog/gst'
import { loadProductFaqs, loadProductMedia, mediaStructuredData, resolveImageUrls, resolveMedia } from '@/lib/catalog/product-media'
import { loadProductAddons } from '@/lib/catalog/product-addons'
import ProductInfoSections, { faqJsonLd } from '@/components/visitor/pdp/ProductInfoSections'
import { itemConditionLd, productExtrasLd, returnPolicyLd } from '@/lib/catalog/product-jsonld'
import { publicProduct } from '@/lib/catalog/public-product'
import { BRAND_DEFAULTS_SQL, withBrandDefaults } from '@/lib/catalog/catalog-defaults'
import { storeSlug } from '@/lib/i18n/content/entities/catalog-slugs'
import { PRODUCT_CARD, contentLocaleForRequest, localizeOne, localizeRows } from '@/lib/i18n/content/overlay'
import { ownerRibbon } from '@/lib/catalog/ribbon'
import { unitDefaultOrderSql } from '@jeffi/api-contracts/src/selling-units'

// The catalog links a product by its slug in the buyer's language.
const getProductBySlug = cache(async (slug: string) => {
  const product = await getProductRowBySlug(await storeSlug('product', slug))
  if (!product) return product
  // product_media drives the gallery (every kind, variant / sub-variant inheritance); FAQs show below.
  const [media, faqs, addons] = await Promise.all([
    loadProductMedia(product.id),
    loadProductFaqs(product.id, { publishedOnly: true }),
    loadProductAddons(product.id, { activeOnly: true }),
  ])
  return { ...publicProduct(withBrandDefaults(product)), media, faqs, addons }
})

async function getProductRowBySlug(slug: string) {
  const { gstEnabled } = await getFeatureFlags()
  const MIN_PRICE_SQL = gstEnabled ? VARIANT_MIN_PRICE_INCL_GST_SQL : VARIANT_MIN_PRICE_EX_GST_SQL
  return queryOne(
    `
    SELECT p.*,
      ${BRAND_DEFAULTS_SQL},
      json_build_object('id', c.id, 'name', c.name, 'slug', c.slug,
        'return_allowed',          COALESCE(c.return_allowed,          pc.return_allowed),
        'return_window_days',      COALESCE(c.return_window_days,      pc.return_window_days),
        'replacement_allowed',     COALESCE(c.replacement_allowed,     pc.replacement_allowed),
        'replacement_window_days', COALESCE(c.replacement_window_days, pc.replacement_window_days)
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
               (SELECT json_agg(sv ORDER BY sv.sub_variant_name)
                FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true),
               '[]'::json
             )
           ) ORDER BY pv.variant_name
         )
         FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true),
        '[]'::json
      ) AS product_variants,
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
      ) AS product_units,
      ${MIN_PRICE_SQL} AS variant_min_price,
      ${VARIANT_MIN_MRP_SQL} AS variant_min_mrp,
      ${VARIANT_STOCK_TOTAL_SQL} AS variant_stock_total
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
  const product = await localizeOne(await getProductBySlug(slug), await contentLocaleForRequest(), PRODUCT_CARD)
  const t = await getTranslations('business.product.page')
  if (!product) return { title: t('notFound') }

  const { gstEnabled } = await getFeatureFlags()
  const primaryImage = product.product_images?.find((img: any) => img.is_primary) || product.product_images?.[0]
  const displayPrice =
    product.has_variants && product.variant_min_price
      ? product.variant_min_price
      : pickUnitPrice({ inclusive: product.base_price, exGst: product.price_ex_gst }, gstEnabled)
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://jeffistoress.com'
  const storeName = (await getStoreIdentity()).name
  const fallbackDescription = t('metaDescription', { name: product.name, store: storeName })
  const { currency } = await getAppRegion()

  return {
    title: `${product.name} | ${storeName}`,
    description: product.description?.slice(0, 160) || fallbackDescription,
    openGraph: {
      title: product.name,
      description: product.description?.slice(0, 160) || fallbackDescription,
      url: `${baseUrl}/products/${product.slug}`,
      images: primaryImage ? [{ url: primaryImage.image_url, alt: product.name }] : [],
      type: 'website',
    },
    other: {
      'product:price:amount': String(Number(displayPrice)),
      'product:price:currency': currency,
    },
  }
}

function buildProductJsonLd(product: any, baseUrl: string, currency: string, country: string) {
  const fromMedia = resolveImageUrls(product.media ?? [])
  const images = fromMedia.length ? fromMedia : (product.product_images || []).map((img: any) => img.image_url)
  const subjectOf = mediaStructuredData(resolveMedia(product.media ?? []), product.name, product.description)
  const hasVariants = product.has_variants && product.product_variants?.length > 0
  const itemCondition = itemConditionLd(product)
  const returns = returnPolicyLd(product, country)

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
          url: `${baseUrl}/products/${product.slug}?sku=${encodeURIComponent(v.sku)}`,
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
          url: `${baseUrl}/products/${product.slug}`,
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
    ${VARIANT_MIN_MRP_SQL} AS variant_min_mrp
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
  const source = await getProductBySlug(slug)

  if (!source) {
    notFound()
  }
  // Related products dedupe on the source name; everything shown is in the visitor's language.
  const locale = await contentLocaleForRequest()
  const product = (await localizeOne(source, locale, PRODUCT_CARD)) ?? source

  const hdrs = await headers()
  const host = hdrs.get('x-forwarded-host') ?? hdrs.get('host') ?? ''

  const { gstEnabled } = await getFeatureFlags()

  const [relatedProducts, deliverySettings] = await Promise.all([
    getRelatedProducts(product.id, product.category_id, source.name).then(rows => localizeRows(rows, locale, PRODUCT_CARD)),
    // Use the authoritative delivery setting (same one checkout uses), not the
    // stale separate 'free_shipping_threshold' key.
    (await import('@/lib/shipping/delivery-settings')).getDeliverySettings(),
  ])
  const freeShippingThreshold = deliverySettings.freeThreshold
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://jeffistoress.com'
  const appRegion = await getAppRegion()
  const jsonLd = buildProductJsonLd(product, baseUrl, appRegion.currency, appRegion.country)
  const faqLd = faqJsonLd(product.faqs ?? [])
  const skuParam = typeof resolvedSearchParams.sku === 'string' ? resolvedSearchParams.sku : undefined

  const primaryImage = product.product_images?.find((img: any) => img.is_primary) || product.product_images?.[0]
  const hasVariants = product.has_variants && product.product_variants?.length > 0
  const displayPrice =
    hasVariants && product.variant_min_price
      ? product.variant_min_price
      : pickUnitPrice({ inclusive: product.base_price, exGst: product.price_ex_gst }, gstEnabled)
  const rawMrp = product.mrp ? Number(product.mrp) : product.variant_min_mrp ? Number(product.variant_min_mrp) : null
  const gstRate = Number(product.gst_percentage ?? 0)
  // MRP is stored GST-inclusive. When GST is off, displayPrice is ex-GST, so put
  // the MRP on the same ex-GST basis before computing/showing the discount.
  const mrp = !gstEnabled && rawMrp != null && gstRate > 0 ? round2(rawMrp / (1 + gstRate / 100)) : rawMrp
  const mrpDiscount = mrpDiscountPct(mrp, Number(displayPrice))
  const t = await getTranslations('business.product.page')
  const tn = await getTranslations('business.nav')

  return (
    <div className="bg-surface min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />

      <TrackRecentlyViewed
        id={product.id}
        name={product.name}
        slug={product.slug}
        price={Number(displayPrice)}
        mrp={mrp}
        brand={product.brands?.name || null}
        inStock={
          product.has_variants ? Number(product.variant_stock_total ?? 0) > 0 : product.stock_status !== 'Out of Stock'
        }
        image={primaryImage?.thumbnail_url || primaryImage?.image_url || null}
        categoryId={product.category_id || null}
        ribbon={ownerRibbon(product)}
      />
      {/* Breadcrumb */}
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4">
          <nav className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <Link
              href={bp('/business', host)}
              className="text-foreground-muted hover:text-accent-500 whitespace-nowrap"
            >
              {tn('home')}
            </Link>
            <span className="text-foreground-muted">/</span>
            <Link
              href={bp('/business/products', host)}
              className="text-foreground-muted hover:text-accent-500 whitespace-nowrap"
            >
              {tn('products')}
            </Link>
            {product.categories && (
              <>
                <span className="text-foreground-muted">/</span>
                <Link
                  href={bp('/business/categories/' + product.categories.slug, host)}
                  className="text-foreground-muted hover:text-accent-500 whitespace-nowrap hidden sm:inline"
                >
                  {product.categories.name}
                </Link>
                <span className="text-foreground-muted sm:hidden">...</span>
              </>
            )}
            <span className="text-foreground-muted hidden sm:inline">/</span>
            <span className="min-w-0 text-foreground font-medium truncate hidden sm:inline">{product.name}</span>
          </nav>
        </div>
      </div>

      <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
        {/* Product Details */}
        <div className="bg-surface-elevated rounded-lg shadow-sm border border-border-default overflow-hidden mb-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 lg:gap-8 p-4 sm:p-6 lg:p-8 lg:items-start">
            <ProductDetailClient
              product={product}
              initialSkuParam={skuParam}
              freeShippingThreshold={freeShippingThreshold}
              deliveryChargesEnabled={deliverySettings.enabled}
            />
          </div>
        </div>

        <ProductSpecifications product={product} />

        <ProductInfoSections product={product} faqs={product.faqs} />
        {faqLd && (
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd).replace(/</g, '\\u003c') }} />
        )}

        {/* Features & Use Cases (AI-enriched) */}
        {(() => {
          const p = product as any
          const hasFeatures = p.ai_features?.length > 0
          const hasUseCases = p.ai_use_cases?.length > 0
          const hasWhoUses = p.ai_who_uses_it
          const hasApplication = p.ai_application

          if (!hasFeatures && !hasUseCases && !hasWhoUses && !hasApplication) return null

          return (
            <div className="bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-8 mb-4 sm:mb-8">
              <h2 className="text-xl font-bold text-foreground mb-4 sm:mb-6">{t('featuresTitle')}</h2>
              <div className="space-y-6">
                {hasFeatures && (
                  <div>
                    <p className="text-xs text-foreground-muted mb-2 uppercase tracking-wide">{t('keyFeatures')}</p>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-12 gap-y-1.5">
                      {(p.ai_features as string[]).map((f: string, i: number) => (
                        <li key={i} className="flex items-start gap-2 text-sm text-foreground [overflow-wrap:anywhere]">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500" />
                          {f}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {hasUseCases && (
                  <>
                    {hasFeatures && <div className="border-t border-border-default" />}
                    <div>
                      <p className="text-xs text-foreground-muted mb-2 uppercase tracking-wide">{t('useCases')}</p>
                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-12 gap-y-1.5">
                        {(p.ai_use_cases as string[]).map((u: string, i: number) => (
                          <li key={i} className="flex items-start gap-2 text-sm text-foreground [overflow-wrap:anywhere]">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500" />
                            {u}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </>
                )}
                {(hasWhoUses || hasApplication) && (
                  <>
                    {(hasFeatures || hasUseCases) && <div className="border-t border-border-default" />}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-12 gap-y-5">
                      {hasWhoUses && (
                        <div>
                          <p className="text-xs text-foreground-muted mb-0.5">{t('whoUses')}</p>
                          <p className="font-semibold text-foreground text-sm">{p.ai_who_uses_it}</p>
                        </div>
                      )}
                      {hasApplication && (
                        <div>
                          <p className="text-xs text-foreground-muted mb-0.5">{t('application')}</p>
                          <p className="font-semibold text-foreground text-sm">{p.ai_application}</p>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )
        })()}

        {/* Inline Compare Section */}
        {relatedProducts.length >= 1 &&
          (() => {
            const primaryImage =
              product.product_images?.find((img: any) => img.is_primary) || product.product_images?.[0]
            const displayPrice =
              product.has_variants && product.variant_min_price
                ? Number(product.variant_min_price)
                : pickUnitPrice({ inclusive: product.base_price, exGst: product.price_ex_gst }, gstEnabled)
            const rawMrp = product.mrp
              ? Number(product.mrp)
              : product.variant_min_mrp
                ? Number(product.variant_min_mrp)
                : null
            const gstRate = Number(product.gst_percentage ?? 0)
            // MRP is GST-inclusive; when GST is off, rebase it to ex-GST to match displayPrice.
            const mrp = !gstEnabled && rawMrp != null && gstRate > 0 ? round2(rawMrp / (1 + gstRate / 100)) : rawMrp
            return (
              <PdpCompareSection
                fullComparison={false}
                currentProduct={{
                  id: product.id,
                  name: product.name,
                  slug: product.slug,
                  price: displayPrice,
                  mrp,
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
                      : pickUnitPrice({ inclusive: rp.base_price, exGst: rp.price_ex_gst }, gstEnabled)
                  const rRawMrp = rp.mrp ? Number(rp.mrp) : rp.variant_min_mrp ? Number(rp.variant_min_mrp) : null
                  const rGstRate = Number(rp.gst_percentage ?? 0)
                  // MRP is GST-inclusive; when GST is off, rebase it to ex-GST to match rPrice.
                  const rMrp =
                    !gstEnabled && rRawMrp != null && rGstRate > 0 ? round2(rRawMrp / (1 + rGstRate / 100)) : rRawMrp
                  return {
                    id: rp.id,
                    name: rp.name,
                    slug: rp.slug,
                    price: rPrice,
                    mrp: rMrp,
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
        {product.description ? (
          <div className="bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-8 mb-4 sm:mb-8">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-3 sm:mb-4">{t('description')}</h2>
            <p className="text-foreground-secondary leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{product.description}</p>
            <ProductPitchLine
              productName={product.name}
              brand={product.brands?.name || null}
              category={product.categories?.name || null}
            />
          </div>
        ) : (
          <div className="mb-8">
            <ProductPitchLine
              productName={product.name}
              brand={product.brands?.name || null}
              category={product.categories?.name || null}
            />
          </div>
        )}

        {/* Product Reviews */}
        <ProductReviews productId={product.id} productName={product.name} />

        {/* Recently Viewed */}
        <RecentlyViewed excludeId={product.id} basePath={bp('/business/products', host)} />

        {/* Personalised picks */}
        <FeaturedForYou variant="business" href={bp('/business/products', host)} />

        {/* Related Products */}
        {relatedProducts.length >= 4 && (
          <div className="mt-8 sm:mt-10">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-4 sm:mb-6">{t('related')}</h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {relatedProducts.map((relatedProduct: any) => {
                const relatedPrimaryImage =
                  relatedProduct.product_images?.find((img: any) => img.is_primary) ||
                  relatedProduct.product_images?.[0]
                const relatedHasVariants = relatedProduct.has_variants
                const relatedDisplayPrice =
                  relatedHasVariants && relatedProduct.variant_min_price
                    ? Number(relatedProduct.variant_min_price)
                    : pickUnitPrice(
                        { inclusive: relatedProduct.base_price, exGst: relatedProduct.price_ex_gst },
                        gstEnabled
                      )
                const relatedRawMrp = relatedProduct.mrp
                  ? Number(relatedProduct.mrp)
                  : relatedProduct.variant_min_mrp
                    ? Number(relatedProduct.variant_min_mrp)
                    : null
                const relatedGstRate = Number(relatedProduct.gst_percentage ?? 0)
                // MRP is GST-inclusive; when GST is off, rebase it to ex-GST to match relatedDisplayPrice.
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
                    effectiveStock={relatedStock}
                    isDigital={!!relatedProduct.is_digital}
                    primaryImage={relatedPrimaryImage || null}
                    brandName={relatedProduct.brands?.name || null}
                    categoryName={relatedProduct.categories?.name || null}
                    categoryId={relatedProduct.categories?.id || null}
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
    </div>
  )
}
