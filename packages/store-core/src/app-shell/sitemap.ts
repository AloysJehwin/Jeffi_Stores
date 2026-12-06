import type { MetadataRoute } from 'next'
import { queryMany } from '@/lib/shared/db'
import { getStorePolicies } from '@/lib/legals/store-policies'
import { localizeSitemap } from '@/lib/i18n/alternates'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { allLocalizedSlugs, slugPath, slugPaths } from '@/lib/i18n/content/entities/catalog-slugs'
import { siteOrigin } from './site-origin'

type Row = { id?: string; slug: string; updated_at: Date | null }

/** Every public page of the store, so search and AdSense crawlers can find the whole catalogue. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = await siteOrigin()
  const [products, categories, brands, policies, productSlugs, categorySlugs] = await Promise.all([
    queryMany<Row>(`SELECT id::text AS id, slug, updated_at FROM products WHERE is_active = true AND slug IS NOT NULL ORDER BY updated_at DESC NULLS LAST`).catch(() => []),
    queryMany<Row>(`SELECT id::text AS id, slug, updated_at FROM categories WHERE is_active = true AND slug IS NOT NULL`).catch(() => []),
    queryMany<Row>(`SELECT slug, created_at AS updated_at FROM brands WHERE is_active = true AND slug IS NOT NULL`).catch(() => []),
    getStorePolicies().catch(() => []),
    allLocalizedSlugs('product'),
    allLocalizedSlugs('category'),
  ])

  const page = (path: string, priority: number, lastModified?: Date | null) => ({
    url: `${origin}${path}`,
    priority,
    ...(lastModified ? { lastModified } : {}),
  })
  // A product or category under its own slug in each language that has one.
  const slugged = (prefix: string, row: Row, slugs: typeof productSlugs, priority: number) => ({
    ...page(slugPath(prefix, row.slug), priority, row.updated_at),
    paths: slugPaths(prefix, row.slug, slugs.get(row.id ?? '') ?? {}),
  })

  const entries = [
    page('/', 1),
    page('/products', 0.9),
    page('/categories', 0.8),
    page('/brands', 0.7),
    page('/about', 0.5),
    page('/contact', 0.5),
    page('/support', 0.4),
    page('/return-policy', 0.3),
    page('/legal', 0.3),
    ...policies.map(p => page(`/legal/${p.slug}`, 0.3)),
    ...categories.map(c => slugged('/categories', c, categorySlugs, 0.8)),
    ...brands.map(b => page(`/brands/${b.slug}`, 0.6, b.updated_at)),
    ...products.map(p => slugged('/products', p, productSlugs, 0.7)),
  ]
  return localizeSitemap(entries, origin, await getStoreLocales())
}
