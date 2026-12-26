// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryMany: vi.fn(), query: vi.fn(), headers: vi.fn(), siteOrigin: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryMany: m.queryMany }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ getCurrentTenant: () => null }))
vi.mock('next/headers', () => ({ headers: m.headers }))
vi.mock('@/app-shell/site-origin', () => ({ siteOrigin: m.siteOrigin }))

import { getStoreLocales, invalidateStoreLocales, parseStoreLocales, setStoreLocales } from '@/lib/i18n/store-locales'
import { keptFromSearch, languageAlternates, localizeSitemap, requestLocalePath, storeAlternates, storeRobots } from '@/lib/i18n/alternates'

const ORIGIN = 'https://shop.example'
const TAMIL = { defaultLocale: 'en' as const, enabled: ['en' as const, 'ta' as const] }
const rows = (defaultLocale: string, enabled: string) => [
  { key: 'locale_default', value: defaultLocale },
  { key: 'locales_enabled', value: enabled },
]

beforeEach(() => {
  invalidateStoreLocales()
  m.headers.mockResolvedValue(new Headers())
  m.siteOrigin.mockResolvedValue(ORIGIN)
  m.queryMany.mockResolvedValue([])
  m.query.mockResolvedValue({ rows: [] })
})

describe('store languages', () => {
  it('offers English only when nothing is set', () => {
    expect(parseStoreLocales()).toEqual({ defaultLocale: 'en', enabled: ['en'] })
    expect(parseStoreLocales('xx', 'yy')).toEqual({ defaultLocale: 'en', enabled: ['en'] })
  })

  it('always offers the default and ignores unknown codes', () => {
    expect(parseStoreLocales('hi', ' ta , xx')).toEqual({ defaultLocale: 'hi', enabled: ['hi', 'ta'] })
  })

  it('reads the settings once and keeps them', async () => {
    m.queryMany.mockResolvedValue(rows('en', 'en,ta'))
    expect(await getStoreLocales()).toEqual(TAMIL)
    expect(await getStoreLocales()).toEqual(TAMIL)
    expect(m.queryMany).toHaveBeenCalledTimes(1)
  })

  it('falls back to English when the read fails, and tries again next time', async () => {
    m.queryMany.mockRejectedValueOnce(new Error('down'))
    expect(await getStoreLocales()).toEqual({ defaultLocale: 'en', enabled: ['en'] })
    m.queryMany.mockResolvedValue(rows('en', 'ta'))
    expect(await getStoreLocales()).toEqual(TAMIL)
  })

  it('writes a cleaned list', async () => {
    expect(await setStoreLocales({ defaultLocale: 'ta', enabled: ['en', 'nope'] })).toEqual({ defaultLocale: 'ta', enabled: ['en', 'ta'] })
    expect(m.query.mock.calls[0][1]).toEqual([['locale_default', 'locales_enabled'], ['ta', 'en,ta']])
  })
})

describe('hreflang', () => {
  it('adds nothing for a one-language store', () => {
    const one = { defaultLocale: 'en' as const, enabled: ['en' as const] }
    expect(languageAlternates(ORIGIN, '/about', one)).toBeUndefined()
    const entries = [{ url: `${ORIGIN}/about` }]
    expect(localizeSitemap(entries, ORIGIN, one)).toBe(entries)
  })

  it('lists each page once per language with x-default', () => {
    const languages = { en: `${ORIGIN}/about`, ta: `${ORIGIN}/ta/about`, 'x-default': `${ORIGIN}/about` }
    expect(languageAlternates(ORIGIN, '/about', TAMIL)).toEqual(languages)
    expect(localizeSitemap([{ url: `${ORIGIN}/about`, priority: 0.5 }], ORIGIN, TAMIL)).toEqual([
      { url: `${ORIGIN}/about`, priority: 0.5, alternates: { languages } },
      { url: `${ORIGIN}/ta/about`, priority: 0.5, alternates: { languages } },
    ])
  })

  it('makes the canonical follow the language being served', async () => {
    m.queryMany.mockResolvedValue(rows('en', 'en,ta'))
    m.headers.mockResolvedValue(new Headers({ 'x-jeffi-locale': 'ta' }))
    expect((await storeAlternates('/cart')).canonical).toBe(`${ORIGIN}/ta/cart`)
  })

  it('uses a translated slug in the languages that have one', async () => {
    const paths = { ta: '/products/neela-koppai' }
    const languages = { en: `${ORIGIN}/products/blue-mug`, ta: `${ORIGIN}/ta/products/neela-koppai`, 'x-default': `${ORIGIN}/products/blue-mug` }
    expect(languageAlternates(ORIGIN, '/products/blue-mug', TAMIL, paths)).toEqual(languages)
    expect(localizeSitemap([{ url: `${ORIGIN}/products/blue-mug`, paths }], ORIGIN, TAMIL)).toEqual([
      { url: `${ORIGIN}/products/blue-mug`, alternates: { languages } },
      { url: `${ORIGIN}/ta/products/neela-koppai`, alternates: { languages } },
    ])
    m.queryMany.mockResolvedValue(rows('en', 'en,ta'))
    m.headers.mockResolvedValue(new Headers({ 'x-jeffi-locale': 'ta' }))
    expect((await storeAlternates('/products/blue-mug', paths)).canonical).toBe(`${ORIGIN}/ta/products/neela-koppai`)
    expect(await requestLocalePath('/products/neela-koppai')).toBe('/ta/products/neela-koppai')
  })

  it('offers an untranslated page in the default language only', async () => {
    const HINDI = { defaultLocale: 'en' as const, enabled: ['en' as const, 'ta' as const, 'hi' as const] }
    const languages = { en: `${ORIGIN}/brands/acme`, hi: `${ORIGIN}/hi/brands/acme`, 'x-default': `${ORIGIN}/brands/acme` }
    expect(languageAlternates(ORIGIN, '/brands/acme', HINDI, undefined, ['hi'])).toEqual(languages)
    expect(languageAlternates(ORIGIN, '/brands/acme', HINDI, undefined, [])).toBeUndefined()
    expect(localizeSitemap([{ url: `${ORIGIN}/brands/acme`, translated: ['hi'] }, { url: `${ORIGIN}/brands/zed`, translated: [] }], ORIGIN, HINDI)).toEqual([
      { url: `${ORIGIN}/brands/acme`, alternates: { languages } },
      { url: `${ORIGIN}/hi/brands/acme`, alternates: { languages } },
      { url: `${ORIGIN}/brands/zed` },
    ])
    m.queryMany.mockResolvedValue(rows('en', 'en,ta,hi'))
    m.headers.mockResolvedValue(new Headers({ 'x-jeffi-locale': 'ta' }))
    expect(await storeAlternates('/brands/acme', undefined, ['hi'])).toEqual({ canonical: `${ORIGIN}/brands/acme`, languages })
    m.headers.mockResolvedValue(new Headers({ 'x-jeffi-locale': 'hi' }))
    expect((await storeAlternates('/brands/acme', undefined, ['hi'])).canonical).toBe(`${ORIGIN}/hi/brands/acme`)
  })

  it('names a beta language in hreflang but keeps its pages out of the sitemap and the index', async () => {
    const german = { defaultLocale: 'en' as const, enabled: ['en' as const, 'de' as const] }
    const languages = { en: `${ORIGIN}/about`, de: `${ORIGIN}/de/about`, 'x-default': `${ORIGIN}/about` }
    expect(languageAlternates(ORIGIN, '/about', german)).toEqual(languages)
    expect(localizeSitemap([{ url: `${ORIGIN}/about` }], ORIGIN, german)).toEqual([{ url: `${ORIGIN}/about`, alternates: { languages } }])
    m.queryMany.mockResolvedValue(rows('en', 'en,de'))
    m.headers.mockResolvedValue(new Headers({ 'x-jeffi-locale': 'de' }))
    expect(await storeRobots()).toEqual({ index: false, follow: true })
    m.headers.mockResolvedValue(new Headers({ 'x-jeffi-locale': 'en' }))
    expect(await storeRobots()).toBeUndefined()
  })

  it('indexes a beta language that is the store\'s own default, and never a live one', async () => {
    expect(keptFromSearch('de', { defaultLocale: 'de', enabled: ['de', 'en'] })).toBe(false)
    expect(keptFromSearch('ta', TAMIL)).toBe(false)
    m.queryMany.mockResolvedValue(rows('en', 'en,ta'))
    m.headers.mockResolvedValue(new Headers({ 'x-jeffi-locale': 'ta' }))
    expect(await storeRobots()).toBeUndefined()
  })

  it('drops slug paths from a one-language sitemap', () => {
    const one = { defaultLocale: 'en' as const, enabled: ['en' as const] }
    expect(localizeSitemap([{ url: `${ORIGIN}/products/a`, paths: { ta: '/products/b' } }], ORIGIN, one)).toEqual([{ url: `${ORIGIN}/products/a` }])
  })
})
