// Which languages staff, business buyers and owners are offered, and the one a page of theirs opens in.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { offeredLocales } from '@jeffi/i18n'

const m = vi.hoisted(() => ({ country: 'IN', principal: vi.fn(), saved: vi.fn(), query: vi.fn(), cookie: undefined as string | undefined, accept: 'en' }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'accept-language': m.accept }),
  cookies: async () => ({ get: () => (m.cookie ? { value: m.cookie } : undefined) }),
}))
vi.mock('@/lib/i18n/store-formatters', () => ({ getAppRegion: async () => ({ country: m.country }) }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: vi.fn() }))
vi.mock('@/lib/i18n/principal', () => ({ currentPrincipal: m.principal }))
vi.mock('@/lib/i18n/preference', () => ({ getPreferredLocale: m.saved }))
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query: m.query }) }))

import { getAppLocales } from '@/lib/i18n/app-locales'
import { resolveRequestLocale } from '@/lib/i18n/resolve-locale'

beforeEach(() => {
  Object.assign(m, { country: 'IN', cookie: undefined, accept: 'en' })
  m.principal.mockReset().mockResolvedValue({ type: 'admin', id: 'a1' })
  m.saved.mockReset().mockResolvedValue(null)
  m.query.mockReset().mockResolvedValue({ rows: [] })
})

describe('getAppLocales', () => {
  it('offers staff and buyers of an Indian store the live languages', async () => {
    expect(await getAppLocales('admin')).toEqual(offeredLocales())
    expect(await getAppLocales('business')).toEqual(offeredLocales())
  })

  it("offers those of a store abroad its country's own first", async () => {
    m.country = 'DE'
    expect((await getAppLocales('admin')).slice(0, 2)).toEqual(['en', 'de'])
    expect(await getAppLocales('business')).toContain('hi')
  })

  it('offers an owner the languages of their store abroad, and the console the live ones', async () => {
    m.query.mockResolvedValue({ rows: [{ country: 'AE' }] })
    expect((await getAppLocales('controller', { type: 'owner', id: 'o-ae' })).slice(0, 2)).toEqual(['en', 'ar'])
    expect(await getAppLocales('controller', { type: 'controller', id: 'c1' })).toEqual(offeredLocales())
    expect(await getAppLocales('controller', null)).toEqual(offeredLocales())
    m.query.mockResolvedValue({ rows: [] })
    expect(await getAppLocales('controller', { type: 'owner', id: 'o-in' })).toEqual(offeredLocales())
    expect(m.query).toHaveBeenCalledTimes(2)
  })

  it('falls back to the live ones when the store cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.query.mockRejectedValue(new Error('down'))
    expect(await getAppLocales('controller', { type: 'owner', id: 'o-down' })).toEqual(offeredLocales())
  })
})

describe('resolveRequestLocale', () => {
  it("opens the pages of a German store in the person's or the browser's German, and an Indian store's never", async () => {
    m.saved.mockResolvedValue('de')
    expect(await resolveRequestLocale('admin')).toBe('en')
    m.country = 'DE'
    expect(await resolveRequestLocale('admin')).toBe('de')
    m.saved.mockResolvedValue(null)
    m.accept = 'de-DE,de;q=0.9'
    expect(await resolveRequestLocale('admin')).toBe('de')
    m.cookie = 'en'
    expect(await resolveRequestLocale('admin')).toBe('en')
  })
})
