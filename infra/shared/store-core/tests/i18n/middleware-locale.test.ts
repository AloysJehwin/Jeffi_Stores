// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ locales: vi.fn(), tenant: vi.fn(), slug: vi.fn() }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: m.locales }))
vi.mock('@/lib/tenant-registry', () => ({
  resolveTenantFromHost: m.tenant,
  slugFromHost: m.slug,
  appFromHost: (host: string) => (host.startsWith('admin.') ? 'admin' : null),
}))
vi.mock('@/lib/tenancy/admin-host', () => ({ isControllerHost: (host: string) => host.startsWith('controller.') }))
vi.mock('@/lib/service-routing', () => ({ currentApp: () => null }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: (_tenant: unknown, run: () => unknown) => run() }))

import { storefrontLocale } from '@/lib/i18n/middleware-locale'
import { ecomLocale } from '@/lib/i18n/ecom-locale'
import { ecomHref } from '@/lib/i18n/ecom-paths'

const HOST = 'shop.example'
const request = (path: string, init: { cookie?: string; method?: string } = {}) =>
  new NextRequest(`https://${HOST}${path}`, {
    method: init.method ?? 'GET',
    headers: init.cookie ? { cookie: `jeffi_locale=${init.cookie}` } : {},
  })
const run = (path: string, init?: Parameters<typeof request>[1]) => storefrontLocale(request(path, init), HOST)

beforeEach(() => {
  m.locales.mockResolvedValue({ defaultLocale: 'en', enabled: ['en', 'ta'] })
  m.tenant.mockResolvedValue(null)
  m.slug.mockReturnValue({ slug: null, isCustomDomain: false })
})

describe('storefront language routing', () => {
  it('costs nothing without a prefix or a language cookie', async () => {
    const result = await run('/products')
    expect(result).toMatchObject({ locale: null, path: '/products' })
    expect(m.tenant).not.toHaveBeenCalled()
    expect(m.locales).not.toHaveBeenCalled()
  })

  it('leaves other apps alone', async () => {
    expect(await storefrontLocale(request('/ta'), 'admin.shop.example')).toBeNull()
    expect(await storefrontLocale(request('/ta'), 'controller.shop.example')).toBeNull()
    expect(await storefrontLocale(request('/ta'), 'ecom.shop.example')).toBeNull()
  })

  it('strips an offered prefix and rewrites to the plain route', async () => {
    const result = (await run('/ta/products?q=1'))!
    expect(result.locale).toBe('ta')
    expect(result.request.nextUrl.pathname).toBe('/products')
    expect(result.request.nextUrl.search).toBe('?q=1')
    const response = result.finish(NextResponse.next())
    expect(response.headers.get('x-middleware-next')).toBeNull()
    expect(response.headers.get('x-middleware-rewrite')).toBe(`https://${HOST}/products?q=1`)
  })

  it('keeps the prefix on a same-site redirect', async () => {
    const result = (await run('/ta/account'))!
    const same = result.finish(NextResponse.redirect(`https://${HOST}/login`))
    expect(same.headers.get('location')).toBe(`https://${HOST}/ta/login`)
    const away = result.finish(NextResponse.redirect('https://elsewhere.example/login'))
    expect(away.headers.get('location')).toBe('https://elsewhere.example/login')
  })

  it('sends the default or a dropped language to the plain address', async () => {
    expect((await run('/en/products?q=1'))!.redirectTo).toBe('/products?q=1')
    expect((await run('/hi'))!.redirectTo).toBe('/')
  })

  it('follows the visitor’s own choice on unprefixed pages only', async () => {
    expect((await run('/cart', { cookie: 'ta' }))!.redirectTo).toBe('/ta/cart')
    expect((await run('/cart?preview=1', { cookie: 'ta' }))!.redirectTo).toBeUndefined()
    expect((await run('/cart', { cookie: 'ta', method: 'POST' }))!.redirectTo).toBeUndefined()
    expect((await run('/cart', { cookie: 'hi' }))!.redirectTo).toBeUndefined()
    expect(await run('/api/cart', { cookie: 'ta' })).toMatchObject({ locale: 'ta' })
  })

  it('answers an API call without a cookie in the language of the page that made it, on this host only', async () => {
    const api = (referer: string, cookie?: string) =>
      storefrontLocale(
        new NextRequest(`https://${HOST}/api/auth/otp/verify`, { method: 'POST', headers: { referer, ...(cookie ? { cookie: `jeffi_locale=${cookie}` } : {}) } }),
        HOST,
      )
    const prefixed = (await api(`https://${HOST}/ta/login`))!
    expect(prefixed).toMatchObject({ locale: 'ta' })
    expect(prefixed.redirectTo).toBeUndefined()
    expect(await api(`https://SHOP.example/ta/login?next=%2Fcart`)).toMatchObject({ locale: 'ta' })
    expect(await api('https://elsewhere.example/ta/login')).toMatchObject({ locale: null })
    expect(await api(`https://${HOST}.elsewhere.example/ta/login`)).toMatchObject({ locale: null })
    expect(await api(`https://${HOST}/login`)).toMatchObject({ locale: null })
    expect(await api(`https://${HOST}/hi/login`)).toMatchObject({ locale: null })
    expect(await api(`https://${HOST}/api/ta`)).toMatchObject({ locale: null })
    expect(await api('not a url')).toMatchObject({ locale: null })
    expect(await api(`https://${HOST}/login`, 'ta')).toMatchObject({ locale: 'ta' })
  })

  it('reads no Referer for a page, nor for a GET the CDN may keep', async () => {
    const page = (await storefrontLocale(new NextRequest(`https://${HOST}/products`, { headers: { referer: `https://${HOST}/ta/cart` } }), HOST))!
    expect(page).toMatchObject({ locale: null, path: '/products' })
    expect(page.redirectTo).toBeUndefined()
    const get = await storefrontLocale(new NextRequest(`https://${HOST}/api/products/listing`, { headers: { referer: `https://${HOST}/ta/products` } }), HOST)
    expect(get).toMatchObject({ locale: null })
    expect(m.locales).not.toHaveBeenCalled()
  })

  it('stays out of the way for a host with no store', async () => {
    m.slug.mockReturnValue({ slug: 'gone', isCustomDomain: false })
    expect(await run('/ta/products')).toMatchObject({ locale: null, path: '/products' })
    expect(m.locales).not.toHaveBeenCalled()
  })
})

describe('ecom language routing', () => {
  const ECOM = 'ecom.shop.example'
  const ecom = (path: string, init?: Parameters<typeof request>[1]) => ecomLocale(new NextRequest(`https://${ECOM}${path}`, { method: init?.method ?? 'GET', headers: init?.cookie ? { cookie: `jeffi_locale=${init.cookie}` } : {} }), ECOM)

  it('only acts on the ecom host', () => {
    expect(ecomLocale(request('/hi/pricing'), HOST)).toBeNull()
  })

  it('serves a prefixed marketing page from the plain route in that language', () => {
    const result = ecom('/hi/apps/orders?x=1')!
    expect(result).toMatchObject({ locale: 'hi', path: '/apps/orders' })
    expect(result.request.nextUrl.pathname).toBe('/apps/orders')
    expect(result.request.nextUrl.search).toBe('?x=1')
  })

  it('gives the tools hub and every tool page a language address', () => {
    expect(ecom('/ta/tools/gst-calculator')).toMatchObject({ locale: 'ta', path: '/tools/gst-calculator' })
    expect(ecom('/tools', { cookie: 'hi' })!.redirectTo).toBe('/hi/tools')
    expect(ecomHref('/tools/upi-qr-code-generator?utm_source=x', 'ta')).toBe('/ta/tools/upi-qr-code-generator?utm_source=x')
    expect(ecomHref('/tools/a/b', 'ta')).toBe('/tools/a/b')
  })

  it('has no address in a beta language, which only a store offers', () => {
    expect(ecom('/fr/pricing')).toMatchObject({ locale: null, path: '/fr/pricing' })
    expect(ecom('/pricing', { cookie: 'fr' })!.redirectTo).toBeUndefined()
  })

  it('gives the partners page a language address', () => {
    expect(ecom('/hi/partners')).toMatchObject({ locale: 'hi', path: '/partners' })
    expect(ecomHref('/partners', 'ta')).toBe('/ta/partners')
    expect(ecomHref('/partners#apply', 'ta')).toBe('/ta/partners#apply')
  })

  it('gives the help page a language address', () => {
    expect(ecom('/ta/help')).toMatchObject({ locale: 'ta', path: '/help' })
    expect(ecomHref('/help', 'hi')).toBe('/hi/help')
    expect(ecomHref('/help#films', 'hi')).toBe('/hi/help#films')
  })

  it('gives the accessibility statement a language address', () => {
    expect(ecom('/hi/accessibility')).toMatchObject({ locale: 'hi', path: '/accessibility' })
    expect(ecomHref('/accessibility', 'ta')).toBe('/ta/accessibility')
    expect(ecom('/accessibility', { cookie: 'hi' })!.redirectTo).toBe('/hi/accessibility')
  })

  it('serves an unprefixed marketing page in English whatever Accept-Language says', () => {
    expect(ecom('/pricing')).toMatchObject({ locale: 'en' })
    expect(ecom('/')).toMatchObject({ locale: 'en' })
  })

  it('sends English and its own cookie to the right address', () => {
    expect(ecom('/en/pricing?q=1')!.redirectTo).toBe('/pricing?q=1')
    expect(ecom('/signup', { cookie: 'ta' })!.redirectTo).toBe('/ta/signup')
    expect(ecom('/', { cookie: 'ta' })!.redirectTo).toBe('/ta')
    expect(ecom('/signup', { cookie: 'ta', method: 'POST' })!.redirectTo).toBeUndefined()
  })

  it('leaves the console, checkout and API pages unprefixed', () => {
    for (const path of ['/onboard', '/dashboard/wallet', '/claim/abc', '/pay/x', '/legal/privacy-policy', '/api/ecom/auth/me', '/hi/dashboard']) {
      expect(ecom(path, { cookie: 'ta' })).toMatchObject({ locale: null })
      expect(ecom(path, { cookie: 'ta' })!.redirectTo).toBeUndefined()
    }
    expect(ecomHref('/dashboard', 'ta')).toBe('/dashboard')
    expect(ecomHref('/#apis', 'ta')).toBe('/ta#apis')
    expect(ecomHref('/apps/orders', 'en')).toBe('/apps/orders')
  })
})
