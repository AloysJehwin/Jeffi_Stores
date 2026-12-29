// What of the storefront catalog is cached, for how long, and under which request params.
// Policy and invalidation: infra/docs/plans/infra/CACHING.md.
import { normalizeProductSort } from '@jeffi/api-contracts'
import { cacheActive } from '@/lib/cache'
import { cachedStoreRead, type StoreReadOptions } from '@/lib/cache/scope'
import { liveInStockCount, withCardStock, withListingStock, withProductStock } from '@/lib/catalog/live-stock'

const MAX_VALUE = 120
const PAGES = /^[1-5]$/
// '' is the default order. A stock sort is stock in the row order, so it reads through.
const SORTS = new Set(['', 'created_at', 'price', 'name', 'category', 'discount'])
const DIRS = new Set(['asc', 'desc'])
const NARROWING = ['category', 'brand', 'offer']

/** Categories, brands, banners and facets: few keys, read on every listing. */
export const SHELL: StoreReadOptions = { ttl: 120, swr: 300, domains: ['catalog'] }
const ROWS: StoreReadOptions = { ttl: 60, swr: 60, domains: ['catalog'], keep: r => r.products.length > 0 }
const PRODUCT: StoreReadOptions = { ttl: 60, swr: 60, domains: ['catalog'] }
const HOME_ROW: StoreReadOptions = { ttl: 60, swr: 60, domains: ['catalog'], keep: rows => rows.length > 0 }
// Picked at random from the category's family, so any recent pick will do.
const RELATED: StoreReadOptions = { ttl: 300, swr: 600, domains: ['catalog'] }
// Offers open and close by the clock, which no write announces.
export const OFFERS: StoreReadOptions = { ttl: 60, domains: ['catalog'] }

type Params = Record<string, unknown>

// One value, not a list: otherwise a visitor could make unlimited keys for the same rows.
const single = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_VALUE && !v.includes(',')

/**
 * The params to key a page of the listing by, or null when it must read through. Anything a visitor could vary
 * without limit (search, attribute filters, combinations, unknown values) reads through.
 */
export function cacheableListingParams(searchParams: Params): Record<string, string> | null {
  const key: Record<string, string> = {}
  for (const [name, value] of Object.entries(searchParams)) {
    // `view` only changes how the page draws the rows.
    if (value === undefined || value === '' || name === 'view') continue
    if (!single(value)) return null
    if (NARROWING.includes(name)) key[name] = value
    else if (name === 'page' && PAGES.test(value)) key[name] = value
    else if (name === 'sort' && SORTS.has(normalizeProductSort(value))) key[name] = value
    else if ((name === 'dir' || name === 'order') && DIRS.has(value)) key[name] = value
    else return null
  }
  return NARROWING.filter(name => name in key).length > 1 ? null : key
}

/** Facets are counted over category and brand only. */
export function facetKeyParams(searchParams: Params): { category: string; brand: string } | null {
  const category = searchParams.category ?? ''
  const brand = searchParams.brand ?? ''
  if (!single(category) || !single(brand) || (category && brand)) return null
  return { category, brand }
}

export async function cachedListingPage<T extends { products: any[] }>(
  searchParams: Params,
  gstEnabled: () => Promise<boolean>,
  load: (gstEnabled?: boolean) => Promise<T>
): Promise<T> {
  const key = cacheActive() ? cacheableListingParams(searchParams) : null
  if (!key) return load()
  const gst = await gstEnabled()
  const page = await cachedStoreRead('listing.products', { ...key, gst }, ROWS, () => load(gst))
  return { ...page, products: await withListingStock(page.products) }
}

export async function cachedFacets<T extends { brands: unknown[]; priceMax: number; inStockCount: number }>(
  searchParams: Params,
  gst: boolean,
  conditions: string[],
  params: unknown[],
  load: () => Promise<T>
): Promise<T> {
  const key = cacheActive() ? facetKeyParams(searchParams) : null
  if (!key) return load()
  const keep = (f: T) => f.brands.length > 0 || f.priceMax > 0
  const facets = await cachedStoreRead('listing.facets', { ...key, gst }, { ...SHELL, keep }, load)
  return { ...facets, inStockCount: await liveInStockCount(conditions, params) }
}

/** A product page's row with its media and FAQs. A missing product is not cached. */
export async function cachedProductPage<T extends Record<string, any> | null>(
  slug: string,
  gstEnabled: () => Promise<boolean>,
  load: (gstEnabled?: boolean) => Promise<T>
): Promise<T> {
  if (!cacheActive() || slug.length > 255) return load()
  const gst = await gstEnabled()
  const product = await cachedStoreRead('product.page', { slug, gst }, PRODUCT, () => load(gst))
  return (product ? await withProductStock(product) : product) as T
}

/** A home product row. "Best sellers" is ranked by orders, which don't void the catalog, so it reads through. */
export async function cachedProductRow<T extends Record<string, any>>(
  args: { source: string; limit: number; categorySlug: string | null; gstEnabled: boolean },
  load: () => Promise<T[]>
): Promise<T[]> {
  if (!cacheActive() || args.source === 'best_sellers') return load()
  return withCardStock(await cachedStoreRead('home.row', args, HOME_ROW, load))
}

/** A product page's related products. Their stock is re-read. */
export async function cachedRelatedProducts<T extends Record<string, any>>(
  args: { productId: string; gstEnabled: boolean },
  load: () => Promise<T[]>
): Promise<T[]> {
  if (!cacheActive()) return load()
  return withCardStock(await cachedStoreRead('product.related', args, RELATED, load))
}
