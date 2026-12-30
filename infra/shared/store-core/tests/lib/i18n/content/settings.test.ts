import { describe, it, expect, vi, beforeEach } from 'vitest'

const query = vi.fn()
const queryOne = vi.fn()
vi.mock('@/lib/shared/db', () => ({
  query: (...args: unknown[]) => query(...args),
  queryOne: (...args: unknown[]) => queryOne(...args),
  queryMany: vi.fn(),
}))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: async () => ({ defaultLocale: 'en', enabled: ['en', 'hi', 'ta'] }) }))
vi.mock('@/lib/i18n/content/admin', () => ({ storeSummary: vi.fn() }))

import { contentScopes, coverageOf, getContentLocaleSetting, reconcileContentLocale, setContentLocale } from '@/lib/i18n/content/settings'

const row = (entity: string, locale: string, status: string, origin: string, n: number) => ({ entity, locale, status, origin, n: String(n) })

describe('content language setting', () => {
  beforeEach(() => {
    query.mockReset().mockResolvedValue({ rowCount: 1 })
    queryOne.mockReset()
  })

  it('stores an offered language other than the default', async () => {
    await expect(setContentLocale('ta')).resolves.toBe('ta')
    expect(query.mock.calls[0][0]).toContain('INSERT INTO site_settings')
    expect(query.mock.calls[0][1]).toEqual(['content_locale', 'ta'])
  })

  it.each(['en', '', null, undefined, 'fr', 'te'])('clears the setting for %s', async value => {
    await expect(setContentLocale(value as string | null)).resolves.toBeNull()
    expect(query.mock.calls[0][0]).toContain('DELETE FROM site_settings')
  })

  it('reads the stored language only while it is offered and not the default', async () => {
    queryOne.mockResolvedValue({ value: 'hi' })
    await expect(getContentLocaleSetting()).resolves.toBe('hi')
    queryOne.mockResolvedValue({ value: 'en' })
    await expect(getContentLocaleSetting()).resolves.toBeNull()
    queryOne.mockResolvedValue({ value: 'te' })
    await expect(getContentLocaleSetting()).resolves.toBeNull()
    queryOne.mockResolvedValue(null)
    await expect(getContentLocaleSetting()).resolves.toBeNull()
  })

  it('drops a stored language the store no longer offers', async () => {
    queryOne.mockResolvedValue({ value: 'te' })
    await reconcileContentLocale()
    expect(query).toHaveBeenCalledTimes(1)
    expect(query.mock.calls[0][0]).toContain('DELETE FROM site_settings')
  })

  it('keeps a stored language that is still offered, and does nothing when none is stored', async () => {
    queryOne.mockResolvedValue({ value: 'hi' })
    await reconcileContentLocale()
    queryOne.mockResolvedValue(null)
    await reconcileContentLocale()
    expect(query).not.toHaveBeenCalled()
  })
})

describe('contentScopes', () => {
  it('lists each entity scope once', () => {
    expect(contentScopes('read')).toEqual(expect.arrayContaining(['products:read', 'categories:read']))
    expect(contentScopes('write')).toEqual(expect.arrayContaining(['products:write', 'categories:write']))
    expect(new Set(contentScopes('read')).size).toBe(contentScopes('read').length)
  })
})

describe('coverageOf', () => {
  it('counts per target language and entity, with stale and hand-edited rows inside ready', () => {
    const { locales, entities } = coverageOf(
      [
        row('product', 'hi', 'ready', 'machine', 10),
        row('product', 'hi', 'ready', 'human', 2),
        row('product', 'hi', 'stale', 'human', 1),
        row('product', 'hi', 'pending', 'machine', 4),
        row('category', 'hi', 'failed', 'machine', 3),
        row('product', 'fr', 'ready', 'machine', 99),
      ],
      ['hi', 'ta'],
    )
    expect(locales).toEqual([
      { locale: 'hi', ready: 13, pending: 4, failed: 3, stale: 1, human: 3 },
      { locale: 'ta', ready: 0, pending: 0, failed: 0, stale: 0, human: 0 },
    ])
    expect(entities.find(e => e.entity === 'product')).toEqual({ entity: 'product', ready: 13, pending: 4, failed: 0 })
    expect(entities.find(e => e.entity === 'category')).toEqual({ entity: 'category', ready: 0, pending: 0, failed: 3 })
  })

  it('is empty for a store with one language', () => {
    expect(coverageOf([row('product', 'hi', 'ready', 'machine', 5)], []).locales).toEqual([])
  })
})
