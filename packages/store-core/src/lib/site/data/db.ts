import { getLocale, getTranslations } from 'next-intl/server'
import { ownWayText } from '@jeffi/i18n'
import { queryMany } from '@/lib/shared/db'
import { getFeatureFlags, getStoreIdentity } from '@/lib/catalog/site-controls'
import { shopperStorefrontContent } from '@/lib/i18n/content/site-content'
import { storeAddressLine } from '@/lib/catalog/brand'
import { productCardProps } from '@/lib/catalog/product-card-props'
import { announcesReduction } from '@/lib/catalog/prior-price-shared'
import { listActiveOffers } from '@/lib/catalog/product-offers'
import { offerHref } from '@/lib/catalog/product-offers-shared'
import { REVIEW_QUOTE_PRODUCT, brandsFor, categoriesFor, productsFor, reviewsFor } from '../composed-data'
import { ProductQuery as ProductQuerySchema } from '../composed'
import { money, priorView, soldPrice, stars, type PriorText } from './format'
import { priorText } from './prior-text'
import { siteFormat, type SiteFormat } from './site-format'
import { categoryPhotos, loadBrandIndex, loadBrandPage, loadCategoryIndex, loadCategoryPage } from './taxonomy'
import { safeSrc } from '../code/allow'
import type { ProductDetailView, ProductQuery, ProductView, SiteData } from './types'
import { mapsUrl, parseHours } from '@/lib/site/hours'
import { CATEGORY, contentLocaleForRequest, localizeOne, localizeRows, type LocalizeSpec } from '@/lib/i18n/content/overlay'
import { OFFER } from '@/lib/i18n/content/entities/commerce'
import { termLabel, termTranslations } from '@/lib/i18n/content/entities/catalog-terms'
import { localizeReviews, readerLocale } from '@/lib/i18n/content/entities/catalog-read'

// The live store as a SiteData source: the composed block's bound-parameter queries, mapped to views.

const NEW_DAYS = 30

// The visitor's language over the text (none in admin, previews or a one-language store). Slugs stay the store's
// own: the links and the lookups here go by them.
const PRODUCT_TEXT: LocalizeSpec[] = [{ entity: 'product' }, { entity: 'category', at: 'categories', fields: ['name'] }]

async function ratingsFor(ids: string[]): Promise<Map<string, { rating: number; count: number }>> {
  if (!ids.length) return new Map()
  const rows = await queryMany<{ product_id: string; rating: string; n: string }>(
    `SELECT product_id, avg(rating) AS rating, count(*) AS n FROM product_reviews
      WHERE is_approved = true AND product_id = ANY($1::uuid[]) GROUP BY product_id`,
    [ids]
  )
  return new Map(rows.map(r => [r.product_id, { rating: Math.round(Number(r.rating) * 10) / 10, count: Number(r.n) }]))
}

type BadgeT = Awaited<ReturnType<typeof getTranslations>>

// Outside a request (studio sample renders, scripts) the badges stay English.
const badgeT = () => getTranslations('storefront.siteProduct').catch(() => undefined)

function toView(row: any, gst: boolean, ratings: Map<string, { rating: number; count: number }>, t?: BadgeT, pt?: PriorText, f?: SiteFormat): ProductView {
  const c = productCardProps(row, gst)
  const m = f?.money
  const images = (Array.isArray(row.product_images) ? row.product_images : []) as { image_url?: string; is_primary?: boolean }[]
  const primary = (c.primaryImage as { image_url?: string } | null)?.image_url ?? null
  const hover = images.map(i => i.image_url).find(u => u && u !== primary) ?? null
  const isNew = Date.parse(row.created_at ?? '') > Date.now() - NEW_DAYS * 86400_000
  const r = ratings.get(c.id)
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    url: `/products/${c.slug}`,
    image: primary,
    hoverImage: hover,
    ...soldPrice(c.displayPrice, c.pack, m, f?.pack),
    mrp: c.mrp && c.mrp > c.displayPrice ? money(c.mrp, m) : null,
    discountPct: c.mrpDiscount,
    prior: announcesReduction(c.displayPrice, c.mrp, c.mrpDiscount) ? priorView(c.priorPrice, pt, m) : null,
    // The owner's ribbon text, or none, when they set one; else the automatic badge.
    badge:
      c.ribbon !== undefined
        ? (c.ribbon?.text ?? null)
        : c.mrpDiscount >= 5
          ? t ? t('card.percentOff', { percent: c.mrpDiscount }) : `${c.mrpDiscount}% off`
          : isNew
            ? t ? t('badge.new') : 'New'
            : row.is_featured
              ? t ? t('badge.featured') : 'Featured'
              : null,
    brand: c.brandName,
    category: c.categoryName,
    inStock: c.effectiveStock > 0 || c.isDigital,
    rating: r?.rating ?? null,
    reviewCount: r?.count ?? 0,
    hasVariants: !!c.hasVariants,
    brandSlug: row.brands?.slug ?? null,
    categorySlug: row.categories?.slug ?? null,
    categoryId: c.categoryId,
    isDigital: c.isDigital,
    ...(c.ribbon !== undefined ? { ribbon: c.ribbon } : {}),
  }
}

async function products(q: ProductQuery): Promise<ProductView[]> {
  const parsed = ProductQuerySchema.safeParse(q)
  if (!parsed.success) return []
  const [{ gstEnabled }, locale, f] = await Promise.all([getFeatureFlags(), contentLocaleForRequest(), siteFormat()])
  const rows = await localizeRows(await productsFor(parsed.data, gstEnabled), locale, PRODUCT_TEXT)
  const [ratings, t, pt] = await Promise.all([ratingsFor(rows.map(r => r.id as string)), badgeT(), priorText(f.timeZone)])
  return rows.map(r => toView(r, gstEnabled, ratings, t, pt, f))
}

const attributesOf = (spec: unknown): { name: string; value: string }[] =>
  spec && typeof spec === 'object' && !Array.isArray(spec)
    ? Object.entries(spec as Record<string, unknown>)
        .filter(([, v]) => v != null && v !== '' && typeof v !== 'object')
        .map(([name, v]) => ({ name, value: String(v) }))
    : []

async function product(slug: string): Promise<ProductDetailView | null> {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(slug)) return null
  const [{ gstEnabled }, locale, f] = await Promise.all([getFeatureFlags(), contentLocaleForRequest(), siteFormat()])
  const [found] = await productsFor({ slugs: [slug], sort: 'new', limit: 1 }, gstEnabled)
  const row = await localizeOne(found, locale, PRODUCT_TEXT)
  if (!row) return null
  const attributes = attributesOf(row.specifications)
  const [ratings, t, terms, pt] = await Promise.all([ratingsFor([row.id]), badgeT(), termTranslations(attributes.flatMap(a => [a.name, a.value]), locale), priorText(f.timeZone)])
  const view = toView(row, gstEnabled, ratings, t, pt, f)
  const images = ((row.product_images ?? []) as { image_url?: string }[]).map(i => i.image_url).filter((u): u is string => !!u)
  return {
    ...view,
    description: String(row.description ?? ''),
    shortDescription: String(row.short_description ?? ''),
    images,
    attributes: attributes.map(a => ({ name: termLabel(terms, a.name), value: termLabel(terms, a.value) })),
  }
}

export function dbSiteData(): SiteData {
  return {
    products,
    product,
    async categories(q) {
      const [found, locale] = await Promise.all([categoriesFor({ parent: q.parent ?? null, slugs: q.slugs, limit: q.limit }), contentLocaleForRequest()])
      const rows = await localizeRows(found, locale, CATEGORY)
      // A category without a picture of its own shows its products' photo.
      const photos = await categoryPhotos(rows.filter(c => !safeSrc(c.image_url)).map(c => c.id)).catch(() => new Map<string, string>())
      return rows.map(c => ({ id: c.id, slug: c.slug, name: c.name, url: `/categories/${c.slug}`, image: safeSrc(c.image_url) ? c.image_url : (photos.get(c.id) ?? null) }))
    },
    async brands(q) {
      const rows = await brandsFor({ slugs: q.slugs, featured: q.featured, limit: q.limit })
      return rows.map(b => ({ id: b.id, slug: b.slug, name: b.name, url: `/brands/${b.slug}`, logo: b.logo_url }))
    },
    category: loadCategoryPage,
    brand: loadBrandPage,
    allCategories: loadCategoryIndex,
    allBrands: loadBrandIndex,
    async reviews(q) {
      const [found, locale, reader] = await Promise.all([
        reviewsFor({ productSlug: q.productSlug, minRating: q.minRating, limit: q.limit }),
        contentLocaleForRequest(),
        readerLocale(),
      ])
      // The review in its reader's language, the product's name in the visitor's; the link keeps the store's slug.
      const rows = await localizeRows(await localizeReviews(found, reader), locale, REVIEW_QUOTE_PRODUCT)
      return rows.map(r => ({ ...r, stars: stars(r.rating), productUrl: `/products/${r.productSlug}` }))
    },
    async offers(q) {
      const [all, locale] = await Promise.all([listActiveOffers(), contentLocaleForRequest()])
      const rows = await localizeRows(all.slice(0, q.limit), locale, OFFER)
      return rows.map(o => ({
        id: o.id,
        slug: o.slug,
        title: o.title,
        subtitle: o.subtitle,
        badge: o.badge_text,
        image: o.image_url_card ?? o.image_url,
        mobileImage: o.image_url_mobile,
        url: offerHref(o.slug),
        cta: o.cta_label,
        endsAt: o.ends_at,
      }))
    },
    async store() {
      const [identity, content, address, locale] = await Promise.all([getStoreIdentity(), shopperStorefrontContent(), storeAddressLine().catch(() => ''), getLocale()])
      return {
        name: identity.name,
        tagline: content.metaTagline,
        logo: identity.logoUrl || null,
        email: identity.email,
        // Shoppers are never shown a phone number: the store is reached by email, WhatsApp or /support.
        phone: '',
        address: ownWayText(address, locale),
        about: content.aboutCopy,
        year: new Date().getFullYear(),
        ...(identity.whatsapp ? { whatsapp: identity.whatsapp } : {}),
        ...(Object.keys(identity.socials).length ? { socials: identity.socials } : {}),
        hours: parseHours(content.businessHours || ''),
        phoneUrl: '',
        mapsUrl: mapsUrl(address),
      }
    },
  }
}
