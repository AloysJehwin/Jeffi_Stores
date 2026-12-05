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

  it('stays out of the way for a host with no store', async () => {
    m.slug.mockReturnValue({ slug: 'gone', isCustomDomain: false })
    expect(await run('/ta/products')).toMatchObject({ locale: null, path: '/products' })
    expect(m.locales).not.toHaveBeenCalled()
  })
})
