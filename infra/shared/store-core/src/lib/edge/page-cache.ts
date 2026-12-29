// Which storefront pages CloudFront may keep (infra/docs/plans/EDGE_CDN_RATE_LIMITING.md, section A). An allow list on
// purpose: anything not named here, or any request that looks personal or odd, keeps Next's private no-store.
import type { NextRequest, NextResponse } from 'next/server'
import { LOCALE_COOKIE, matchLocale } from '@jeffi/i18n'
import { surfaceForUA } from '@/lib/catalog/web-surface'
import { isTrackingParam } from './tracking-params'

export const EDGE_PAGE_CACHE_CONTROL = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300, stale-if-error=86400'

// Judged without the locale prefix (the caller passes the routed request). One segment after a section, as the routes are.
// Not the homepage: crawlers get its every section and visitors load them on scroll, which the key can't tell apart.
const PUBLIC_PATH = /^\/(?:(?:about|contact|return-policy)$|(?:products|categories|brands|legal)(?:\/[^/]+)?$|p\/[^/]+$)/

// The listing's own parameters (buildPageUrl in the products page; categories and brands pass the same ones on), the
// page number, and the product page's ?sku= (preselects a variant in the server HTML). preview and layout are not here.
const LISTING_PARAMS = new Set([
  'category', 'brand', 'offer', 'search', 'sort', 'dir', 'order', 'minPrice', 'maxPrice', 'inStock', 'onSale', 'color',
  'grade', 'material', 'finish', 'compliance', 'origin', 'minRating', 'variantType', 'variantValue', 'specKey', 'specValue', 'page',
  'sku',
])

// Client-router fetches (not documents) and Server Actions; x-site-preview is the Site Builder's draft view.
const NEVER_CACHED_HEADERS = ['rsc', 'next-router-prefetch', 'next-router-state-tree', 'next-router-segment-prefetch', 'next-action', 'x-site-preview']

type EdgeRequest = Pick<NextRequest, 'method' | 'headers' | 'cookies' | 'nextUrl'>

const bareHost = (host: string) => host.trim().toLowerCase().replace(/:\d+$/, '')

/** The Cache-Control for this request's page, or null to leave Next's private no-store. */
export function edgeCacheControl(request: EdgeRequest, storefrontHost: boolean): string | null {
  if (process.env.EDGE_PAGE_CACHE !== '1' || !storefrontHost) return null
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  const { headers, cookies, nextUrl } = request
  if (!PUBLIC_PATH.test(nextUrl.pathname)) return null
  if (NEVER_CACHED_HEADERS.some(name => headers.has(name))) return null
  if (cookies.getAll().some(c => /_sid$/i.test(c.name))) return null
  for (const key of nextUrl.searchParams.keys()) if (!LISTING_PARAMS.has(key) && !isTrackingParam(key)) return null
  // Only values the cache key can hold: the locale cookie is part of it, so a junk value would mint a junk entry.
  const locale = cookies.get(LOCALE_COOKIE)?.value
  if (locale !== undefined && !matchLocale(locale)) return null
  // The layout builds canonical and hreflang URLs from x-forwarded-host, which a viewer can send; the key holds only Host.
  const forwarded = headers.get('x-forwarded-host')
  if (forwarded && bareHost(forwarded) !== bareHost(headers.get('host') ?? nextUrl.host)) return null
  // Phones and everything else get different layouts. The key must hold CloudFront-Is-Mobile-Viewer, and our own
  // reading of the user agent must agree with it (they differ for bots, e.g. Googlebot-smartphone).
  const mobile = headers.get('cloudfront-is-mobile-viewer')
  if (mobile !== 'true' && mobile !== 'false') return null
  if ((mobile === 'true') !== (surfaceForUA(headers.get('user-agent')) === 'web_mobile')) return null
  return EDGE_PAGE_CACHE_CONTROL
}

/** Marks a pass-through response cacheable when edgeCacheControl allows it; a redirect, rewrite, cookie or existing Cache-Control keeps things as they are. */
export function applyEdgeCache(request: EdgeRequest, response: NextResponse, storefrontHost: boolean): void {
  const value = edgeCacheControl(request, storefrontHost)
  if (!value) return
  const h = response.headers
  if (h.get('x-middleware-next') !== '1' || h.has('location') || h.has('set-cookie') || response.cookies.getAll().length || h.has('cache-control')) return
  h.set('Cache-Control', value)
}
