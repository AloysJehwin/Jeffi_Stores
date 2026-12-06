import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { NextResponse } from 'next/server'
import { applyEdgeCache, edgeCacheControl, EDGE_PAGE_CACHE_CONTROL } from '@/lib/edge/page-cache'

const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const GOOGLEBOT_PHONE = 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'

// A null header value removes the default.
type Opts = { url?: string; method?: string; headers?: Record<string, string | null>; cookies?: Record<string, string> }

// A stub rather than a NextRequest: the test environment strips host and cookie headers.
function req({ url = 'https://jeffistores.in/products', method = 'GET', headers = {}, cookies = {} }: Opts = {}) {
  const u = new URL(url)
  const h = new Map<string, string>()
  for (const [k, v] of Object.entries({ 'user-agent': DESKTOP, 'cloudfront-is-mobile-viewer': 'false', ...headers })) if (v !== null) h.set(k.toLowerCase(), v)
  const jar = Object.entries(cookies).map(([name, value]) => ({ name, value }))
  return {
    method,
    headers: { get: (k: string) => h.get(k.toLowerCase()) ?? null, has: (k: string) => h.has(k.toLowerCase()) },
    cookies: { getAll: () => jar, get: (name: string) => jar.find(c => c.name === name) },
    nextUrl: { pathname: u.pathname, searchParams: u.searchParams, host: u.host },
  } as unknown as Parameters<typeof edgeCacheControl>[0]
}

describe('edgeCacheControl', () => {
  const saved = process.env.EDGE_PAGE_CACHE
  beforeEach(() => {
    process.env.EDGE_PAGE_CACHE = '1'
  })
  afterEach(() => {
    if (saved === undefined) delete process.env.EDGE_PAGE_CACHE
    else process.env.EDGE_PAGE_CACHE = saved
  })

  const cacheable: Array<[string, Opts]> = [
    ['home', { url: 'https://jeffistores.in/' }],
    ['products', { url: 'https://jeffistores.in/products' }],
    ['product', { url: 'https://jeffistores.in/products/steel-bolt' }],
    ['product variant', { url: 'https://jeffistores.in/products/steel-bolt?sku=SB-10' }],
    ['categories', { url: 'https://jeffistores.in/categories' }],
    ['category', { url: 'https://jeffistores.in/categories/tools' }],
    ['brands', { url: 'https://jeffistores.in/brands' }],
    ['brand', { url: 'https://jeffistores.in/brands/acme' }],
    ['about', { url: 'https://jeffistores.in/about' }],
    ['contact', { url: 'https://jeffistores.in/contact' }],
    ['return policy', { url: 'https://jeffistores.in/return-policy' }],
    ['legal index', { url: 'https://jeffistores.in/legal' }],
    ['legal page', { url: 'https://jeffistores.in/legal/privacy' }],
    ['custom page', { url: 'https://jeffistores.in/p/our-story' }],
    ['HEAD', { method: 'HEAD' }],
    ['listing params', { url: 'https://jeffistores.in/products?category=tools&sort=price&dir=asc&minPrice=10&inStock=1&page=2' }],
    ['tracking params', { url: 'https://jeffistores.in/?utm_source=x&utm_medium=y&fbclid=1&gclid=2&gbraid=3&wbraid=4&msclkid=5' }],
    ['cookies that are not sessions', { cookies: { _ga: '1', jeffi_consent: 'granted', 'jeffi-theme': 'dark' } }],
    ['a valid locale cookie', { cookies: { jeffi_locale: 'ta' } }],
    ['forwarded host equal to host', { headers: { 'x-forwarded-host': 'jeffistores.in' } }],
    ['forwarded host with a port and other case', { headers: { 'x-forwarded-host': 'JeffiStores.in:443' } }],
    ['phone on a mobile viewer', { headers: { 'user-agent': IPHONE, 'cloudfront-is-mobile-viewer': 'true' } }],
    ['tablet is desktop on both sides', { headers: { 'user-agent': IPAD, 'cloudfront-is-mobile-viewer': 'false' } }],
    ['bot phone that CloudFront reads as desktop', { headers: { 'user-agent': GOOGLEBOT_PHONE, 'cloudfront-is-mobile-viewer': 'false' } }],
  ]
  it.each(cacheable)('caches: %s', (_name, opts) => {
    expect(edgeCacheControl(req(opts), true)).toBe(EDGE_PAGE_CACHE_CONTROL)
  })

  it('sends the header the design asks for', () => {
    expect(EDGE_PAGE_CACHE_CONTROL).toBe('public, max-age=0, s-maxage=60, stale-while-revalidate=300, stale-if-error=86400')
  })

  const refused: Array<[string, Opts]> = [
    ...[
      '/cart', '/checkout', '/account', '/account/orders', '/wishlist', '/compare', '/support', '/login', '/signup', '/api/products',
      '/admin', '/vault/library', '/forms/x', '/r/abc', '/pay/upi/1', '/subscribe', '/review', '/birthday',
      '/products/', '/products/a/b', '/categories/a/b', '/brands/a/b', '/legal/a/b', '/about/x', '/aboutx', '/p', '/p/', '/p/a/b', '/Products',
    ].map((p): [string, Opts] => [`path ${p}`, { url: `https://jeffistores.in${p}` }]),
    ...['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].map((method): [string, Opts] => [`method ${method}`, { method }]),
    ...['user_sid', 'business_sid', 'admin_sid', 'owner_sid', 'vault_sid', 'USER_SID', 'x_sid'].map((name): [string, Opts] => [`cookie ${name}`, { cookies: { _ga: '1', [name]: 'abc' } }]),
    ...['rsc', 'next-router-prefetch', 'next-router-state-tree', 'next-router-segment-prefetch', 'next-action', 'x-site-preview'].map(
      (name): [string, Opts] => [`header ${name}`, { headers: { [name]: '1' } }]
    ),
    ...['preview=tok', 'layout=mobile', '_rsc=abc', 'token=x', 'ref=a', 'q=x', 'unknown=1', 'UTM_SOURCE=x', 'utm_=x', 'page=2&unknown=1', 'utm_source=x&preview=tok'].map(
      (qs): [string, Opts] => [`query ${qs}`, { url: `https://jeffistores.in/products?${qs}` }]
    ),
    ['locale cookie with a junk value', { cookies: { jeffi_locale: 'xx' } }],
    ['locale cookie with an empty value', { cookies: { jeffi_locale: '' } }],
    ['forwarded host of another site', { headers: { 'x-forwarded-host': 'evil.example' } }],
    ['forwarded host list', { headers: { 'x-forwarded-host': 'jeffistores.in, evil.example' } }],
    ['no device header', { headers: { 'cloudfront-is-mobile-viewer': null } }],
    ['empty device header', { headers: { 'cloudfront-is-mobile-viewer': '' } }],
    ['device header that is not true or false', { headers: { 'cloudfront-is-mobile-viewer': 'maybe' } }],
    ['desktop browser CloudFront reads as mobile', { headers: { 'user-agent': DESKTOP, 'cloudfront-is-mobile-viewer': 'true' } }],
    ['phone CloudFront reads as desktop', { headers: { 'user-agent': IPHONE, 'cloudfront-is-mobile-viewer': 'false' } }],
    ['bot phone CloudFront reads as mobile', { headers: { 'user-agent': GOOGLEBOT_PHONE, 'cloudfront-is-mobile-viewer': 'true' } }],
  ]
  it.each(refused)('leaves no-store: %s', (_name, opts) => {
    expect(edgeCacheControl(req(opts), true)).toBeNull()
  })

  it('leaves no-store when the host is not a storefront host', () => {
    expect(edgeCacheControl(req(), false)).toBeNull()
  })

  it.each([undefined, '', '0', 'true', 'yes'])('does nothing unless EDGE_PAGE_CACHE is exactly 1 (%s)', value => {
    if (value === undefined) delete process.env.EDGE_PAGE_CACHE
    else process.env.EDGE_PAGE_CACHE = value
    expect(edgeCacheControl(req(), true)).toBeNull()
  })
})

describe('applyEdgeCache', () => {
  const saved = process.env.EDGE_PAGE_CACHE
  beforeEach(() => {
    process.env.EDGE_PAGE_CACHE = '1'
  })
  afterEach(() => {
    if (saved === undefined) delete process.env.EDGE_PAGE_CACHE
    else process.env.EDGE_PAGE_CACHE = saved
  })

  const here = 'https://jeffistores.in/products'
  const withCookie = () => {
    const r = NextResponse.next()
    r.cookies.set('visit', '1')
    return r
  }
  const cases: Array<[string, () => NextResponse, boolean, string | null]> = [
    ['a pass-through is kept', () => NextResponse.next(), true, EDGE_PAGE_CACHE_CONTROL],
    ['a redirect is not', () => NextResponse.redirect(here, 307), true, null],
    ['a rewrite is not', () => NextResponse.rewrite(here), true, null],
    ['a response that sets a cookie is not', withCookie, true, null],
    ['a response with its own Cache-Control is not', () => NextResponse.next({ headers: { 'Cache-Control': 'no-store' } }), true, 'no-store'],
    ['an error response is not', () => new NextResponse('Not found', { status: 404 }), true, null],
    ['a non-storefront host is not', () => NextResponse.next(), false, null],
  ]
  it.each(cases)('%s', (_name, make, storefront, expected) => {
    const response = make()
    applyEdgeCache(req(), response, storefront)
    expect(response.headers.get('Cache-Control')).toBe(expected)
  })

  it('changes nothing with the flag off', () => {
    delete process.env.EDGE_PAGE_CACHE
    const response = NextResponse.next()
    const before = [...response.headers.entries()]
    applyEdgeCache(req(), response, true)
    expect([...response.headers.entries()]).toEqual(before)
  })
})
