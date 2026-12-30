import type { MetadataRoute } from 'next'
import { queryMany } from '@/lib/shared/db'
import { getStorePolicies } from '@/lib/legals/store-policies'
import { NOINDEX_POLICIES } from '@/lib/legals/merchant-agreement'
import { localizeSitemap } from '@/lib/i18n/alternates'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { allLocalizedSlugs, slugPath, slugPaths } from '@/lib/i18n/content/entities/catalog-slugs'
import { translatedLocales } from '@/lib/i18n/content/translated-locales'
import { categoryCounts } from '@/lib/site/data/taxonomy'
import { MIN_LISTING_PRODUCTS } from '@/lib/catalog/listing-seo'
import { siteOrigin } from './site-origin'

type Row = { id?: string; slug: string; updated_at: Date | null }

/**
 * The store's indexable pages, so search and AdSense crawlers find the whole catalogue and nothing thin: no category or
 * brand under MIN_LISTING_PRODUCTS products or hidden by the owner, no redirecting path, and a page in another language
 * only once its own text is translated there.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = await siteOrigin()
  const [products, categoryRows, brands, policies, customPages, productSlugs, categorySlugs, productLangs, categoryLangs, brandLangs, policyLangs] =
    await Promise.all([
      queryMany<Row>(`SELECT id::text AS id, slug, updated_at FROM products WHERE is_active = true AND slug IS NOT NULL ORDER BY updated_at DESC NULLS LAST`).catch(() => []),
      queryMany<Row>(
        `SELECT id::text AS id, slug, updated_at FROM categories
          WHERE is_active = true AND slug IS NOT NULL AND is_draft IS NOT TRUE AND seo_noindex IS NOT TRUE`
      ).catch(() => []),
      queryMany<Row & { product_count: string }>(
        `SELECT b.id::text AS id, b.slug, b.created_at AS updated_at, COUNT(p.id) AS product_count
           FROM brands b JOIN products p ON p.brand_id = b.id AND p.is_active = true
          WHERE b.is_active = true AND b.slug IS NOT NULL AND b.is_draft IS NOT TRUE AND b.seo_noindex IS NOT TRUE
          GROUP BY b.id`
      ).catch(() => []),
      getStorePolicies().catch(() => []),
      queryMany<Row>(
        `SELECT slug, max(updated_at) AS updated_at FROM site_pages
          WHERE audience = 'store' AND page_key = 'custom' AND slug ~ '^[a-z0-9-]{1,120}$' GROUP BY slug`
      ).catch(() => []),
      allLocalizedSlugs('product'),
      allLocalizedSlugs('category'),
      translatedLocales('product'),
      translatedLocales('category'),
      translatedLocales('brand'),
      translatedLocales('store_policy'),
    ])
  const counts = await categoryCounts(categoryRows.map(c => c.id!)).catch(() => new Map<string, number>())
  const categories = categoryRows.filter(c => (counts.get(c.id!) ?? 0) >= MIN_LISTING_PRODUCTS)

  const page = (path: string, priority: number, lastModified?: Date | null, translated?: readonly string[]) => ({
    url: `${origin}${path}`,
    priority,
    ...(lastModified ? { lastModified } : {}),
    ...(translated ? { translated } : {}),
  })
  // A product or category under its own slug in each language its text is translated into.
  const slugged = (prefix: string, row: Row, slugs: typeof productSlugs, langs: Map<string, string[]>, priority: number) => ({
    ...page(slugPath(prefix, row.slug), priority, row.updated_at, langs.get(row.id ?? '') ?? []),
    paths: slugPaths(prefix, row.slug, slugs.get(row.id ?? '') ?? {}),
  })

  // The store-wide pages are translated with the interface; /contact and /return-policy only redirect.
  const entries = [
    page('/', 1),
    page('/products', 0.9),
    page('/categories', 0.8),
    page('/brands', 0.7),
    page('/about', 0.5),
    page('/support', 0.4),
    page('/legal', 0.3),
    page('/accessibility', 0.3),
    ...policies.filter(p => !NOINDEX_POLICIES.has(p.slug)).map(p => page(`/legal/${p.slug}`, 0.3, null, policyLangs.get(p.slug) ?? [])),
    ...customPages.map(p => page(`/p/${p.slug}`, 0.5, p.updated_at, [])),
    ...categories.map(c => slugged('/categories', c, categorySlugs, categoryLangs, 0.8)),
    ...brands
      .filter(b => Number(b.product_count) >= MIN_LISTING_PRODUCTS)
      .map(b => page(`/brands/${b.slug}`, 0.6, b.updated_at, brandLangs.get(b.id ?? '') ?? [])),
    ...products.map(p => slugged('/products', p, productSlugs, productLangs, 0.7)),
  ]
  return localizeSitemap(entries, origin, await getStoreLocales())
}
