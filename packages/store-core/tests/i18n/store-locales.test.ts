// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryMany: vi.fn(), query: vi.fn(), headers: vi.fn(), siteOrigin: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryMany: m.queryMany }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ getCurrentTenant: () => null }))
vi.mock('next/headers', () => ({ headers: m.headers }))
vi.mock('@/app-shell/site-origin', () => ({ siteOrigin: m.siteOrigin }))

import { getStoreLocales, invalidateStoreLocales, parseStoreLocales, setStoreLocales } from '@/lib/i18n/store-locales'
import { languageAlternates, localizeSitemap, storeAlternates } from '@/lib/i18n/alternates'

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
})
