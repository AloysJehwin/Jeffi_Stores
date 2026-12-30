// The language of the page goes onto an account that never chose one, so its mails and messages follow it.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), store: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: m.store }))

import { keepPageLocale, localeFragments, pageLocale } from '@/lib/i18n/page-locale'

const request = (headers: Record<string, string> = {}, cookie?: string) => ({
  headers: new Headers(headers),
  cookies: { get: (name: string) => (cookie && name === 'jeffi_locale' ? { value: cookie } : undefined) },
})

beforeEach(() => {
  m.query.mockReset().mockResolvedValue({ rowCount: 1 })
  m.store.mockReset().mockResolvedValue({ defaultLocale: 'en', enabled: ['en', 'de'] })
})

describe('pageLocale', () => {
  it('reads what the middleware says about a shop page, and nothing else', async () => {
    expect(await pageLocale(request({ 'x-jeffi-locale': 'de' }))).toBe('de')
    // A browser in German on the English pages reads the shop in English.
    expect(await pageLocale(request({ 'accept-language': 'de-DE,de;q=0.9' }, 'de'))).toBeNull()
    expect(await pageLocale({ headers: new Headers() })).toBeNull()
    expect(await pageLocale(request({ 'x-jeffi-locale': 'xx' }))).toBeNull()
  })

  it('is null in the first language of the store', async () => {
    m.store.mockResolvedValue({ defaultLocale: 'de', enabled: ['de', 'en'] })
    expect(await pageLocale(request({ 'x-jeffi-locale': 'de' }))).toBeNull()
    expect(await pageLocale(request({ 'x-jeffi-locale': 'en' }))).toBe('en')
  })

  it('takes the cookie, else the browser, on the business portal', async () => {
    const portal = { host: 'shop.business.example.com' }
    expect(await pageLocale(request({ ...portal, 'accept-language': 'hi-IN,en;q=0.5' }))).toBe('hi')
    expect(await pageLocale(request({ ...portal, 'accept-language': 'hi' }, 'en'))).toBeNull()
    expect(await pageLocale(request({ 'x-auth-portal': 'business', 'accept-language': 'hi' }))).toBe('hi')
    expect(await pageLocale(request({ 'accept-language': 'hi' }), true)).toBe('hi')
    expect(await pageLocale(request({ 'accept-language': 'hi' }))).toBeNull()
    expect(await pageLocale(request(portal))).toBeNull()
  })

  it('does not take the English pages of the portal for the wish of a German buyer', async () => {
    m.store.mockResolvedValue({ defaultLocale: 'de', enabled: ['de', 'en'] })
    expect(await pageLocale(request({ 'accept-language': 'de-DE,de;q=0.9,en;q=0.5' }), true)).toBeNull()
    expect(await pageLocale(request({ 'accept-language': 'en-GB,en;q=0.9' }), true)).toBe('en')
  })

  it('asks for the languages of the store only when a page named one', async () => {
    await pageLocale(request({ 'accept-language': 'de' }))
    expect(m.store).not.toHaveBeenCalled()
  })
})

describe('localeFragments', () => {
  it('adds the column with its parameter, or nothing at all', () => {
    expect(localeFragments('de', 9)).toEqual({ column: ', preferred_locale', value: ', $9', params: ['de'] })
    expect(localeFragments(null, 9)).toEqual({ column: '', value: '', params: [] })
  })
})

describe('keepPageLocale', () => {
  it('writes the language only where none is saved', async () => {
    await keepPageLocale('u-1', request({ 'x-jeffi-locale': 'de' }))
    expect(m.query).toHaveBeenCalledWith(expect.stringMatching(/preferred_locale = \$2 WHERE id = \$1 AND preferred_locale IS NULL/), ['u-1', 'de'])
  })

  it('writes nothing for the pages in the first language', async () => {
    await keepPageLocale('u-1', request())
    expect(m.query).not.toHaveBeenCalled()
  })

  it('never fails its caller', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.query.mockRejectedValue(new Error('down'))
    await expect(keepPageLocale('u-1', request({ 'x-jeffi-locale': 'de' }))).resolves.toBeUndefined()
  })
})
