import { getTranslations } from 'next-intl/server'
import { queryMany } from '@/lib/shared/db'
import { productCardProps } from '@/lib/catalog/product-card-props'
import { announcesReduction } from '@/lib/catalog/prior-price-shared'
import { money, priorView, soldPrice, type PriorText } from '@/lib/site/data/format'
import { priorText } from '@/lib/site/data/prior-text'
import { siteFormat, type SiteFormat } from '@/lib/site/data/site-format'
import { resolveImageUrls } from '@/lib/catalog/product-media-shared'
import type { ProductDetailView, ProductView } from '@/lib/site/data/types'

// Product rows (the product and listing pages' own queries) as the code sections' ProductView binding, mapped the way
// lib/site/data/db.ts maps the composed queries.

const NEW_DAYS = 30

type BadgeT = Awaited<ReturnType<typeof getTranslations>>

export async function ratingsFor(ids: string[]): Promise<Map<string, { rating: number; count: number }>> {
  if (!ids.length) return new Map()
  const rows = await queryMany<{ product_id: string; rating: string; n: string }>(
    `SELECT product_id, avg(rating) AS rating, count(*) AS n FROM product_reviews
      WHERE is_approved = true AND product_id = ANY($1::uuid[]) GROUP BY product_id`,
    [ids]
  )
  return new Map(rows.map(r => [r.product_id, { rating: Math.round(Number(r.rating) * 10) / 10, count: Number(r.n) }]))
}

export function rowView(row: any, gst: boolean, rating?: { rating: number; count: number }, productBase = '/products', t?: BadgeT, pt?: PriorText, f?: SiteFormat): ProductView {
  const c = productCardProps(row, gst)
  const m = f?.money
  const images = (Array.isArray(row.product_images) ? row.product_images : []) as { image_url?: string }[]
  const primary = (c.primaryImage as { image_url?: string } | null)?.image_url ?? null
  const hover = images.map(i => i.image_url).find(u => u && u !== primary) ?? null
  const isNew = Date.parse(row.created_at ?? '') > Date.now() - NEW_DAYS * 86400_000
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    url: `${productBase}/${c.slug}`,
    image: primary,
    hoverImage: hover,
    ...soldPrice(Number(c.displayPrice), c.pack, m, f?.pack),
    mrp: c.mrp && c.mrp > Number(c.displayPrice) ? money(c.mrp, m) : null,
    discountPct: c.mrpDiscount,
    prior: announcesReduction(Number(c.displayPrice), c.mrp, c.mrpDiscount) ? priorView(c.priorPrice, pt, m) : null,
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
    ...(c.ribbon !== undefined ? { ribbon: c.ribbon } : {}),
    brand: c.brandName,
    category: c.categoryName,
    inStock: c.effectiveStock > 0 || c.isDigital,
    rating: rating?.rating ?? null,
    reviewCount: rating?.count ?? 0,
    hasVariants: !!c.hasVariants,
    brandSlug: row.brands?.slug ?? null,
    categorySlug: row.categories?.slug ?? null,
    categoryId: c.categoryId,
    isDigital: c.isDigital,
  }
}

export async function rowViews(rows: any[], gst: boolean, productBase = '/products'): Promise<ProductView[]> {
  const ratings = await ratingsFor(rows.map(r => String(r.id))).catch(() => new Map<string, { rating: number; count: number }>())
  const f = await siteFormat()
  const [t, pt] = await Promise.all([getTranslations('storefront.siteProduct'), priorText(f.timeZone)])
  return rows.map(r => rowView(r, gst, ratings.get(String(r.id)), productBase, t, pt, f))
}

const attributesOf = (spec: unknown): { name: string; value: string }[] =>
  spec && typeof spec === 'object' && !Array.isArray(spec)
    ? Object.entries(spec as Record<string, unknown>)
        .filter(([, v]) => v != null && v !== '' && typeof v !== 'object')
        .map(([name, v]) => ({ name, value: String(v) }))
    : []

/** The product page's own row (with its media and review summary) as the `<Product>` binding. */
export function detailView(row: any, gst: boolean, summary: { average: number; total: number } | null, t?: BadgeT, pt?: PriorText, f?: SiteFormat): ProductDetailView {
  const view = rowView(row, gst, summary && summary.total > 0 ? { rating: Math.round(summary.average * 10) / 10, count: summary.total } : undefined, '/products', t, pt, f)
  const fromMedia = resolveImageUrls(row.media ?? [])
  const images = fromMedia.length
    ? fromMedia
    : ((row.product_images ?? []) as { image_url?: string }[]).map(i => i.image_url).filter((u): u is string => !!u)
  return {
    ...view,
    image: view.image ?? images[0] ?? null,
    description: String(row.description ?? ''),
    shortDescription: String(row.short_description ?? ''),
    images,
    attributes: attributesOf(row.specifications),
  }
}
