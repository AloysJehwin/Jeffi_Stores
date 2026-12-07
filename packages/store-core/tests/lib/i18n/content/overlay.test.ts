import { describe, it, expect, vi, beforeEach } from 'vitest'

const queryMany = vi.fn()
const currentApp = vi.fn()
const getContentLocales = vi.fn()
const getStoreLocales = vi.fn()
const headerGet = vi.fn()
const isPreviewRequest = vi.fn(() => false)
vi.mock('react', async () => ({ ...(await vi.importActual<any>('react')), cache: (fn: any) => fn }))
vi.mock('@/lib/shared/db', () => ({ queryMany: (...a: unknown[]) => queryMany(...a) }))
vi.mock('@/lib/service-routing', () => ({ currentApp: () => currentApp() }))
vi.mock('@/lib/i18n/content/source', () => ({ getContentLocales: () => getContentLocales() }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: () => getStoreLocales() }))
vi.mock('next/headers', () => ({ headers: async () => ({ get: (k: string) => headerGet(k) }) }))
vi.mock('@/lib/i18n/content/preview-scope', () => ({ isPreviewRequest: () => isPreviewRequest() }))

import {
  CATEGORY,
  CATEGORY_PAGE,
  PRODUCT_CARD,
  PRODUCT_PAGE,
  applyTranslations,
  contentLocaleFor,
  contentLocaleForRequest,
  localizeGroups,
  localizeRows,
  wantedIds,
} from '@/lib/i18n/content/overlay'

const key = (e: string, id: string, f: string) => `${e}\u0000${id}\u0000${f}`

beforeEach(() => {
  vi.clearAllMocks()
  currentApp.mockReturnValue('storefront')
  getContentLocales.mockResolvedValue({ source: 'en', targets: ['hi', 'ta'] })
  getStoreLocales.mockResolvedValue({ defaultLocale: 'en', enabled: ['en', 'hi', 'ta'] })
  headerGet.mockReturnValue(null)
  isPreviewRequest.mockReturnValue(false)
})

const card = { id: 'p1', name: 'Hammer', slug: 'hammer', sku: 'HM-500', base_price: 250, short_description: '', categories: { id: 'c1', name: 'Tools', slug: 'tools' } }

describe('wantedIds', () => {
  it('collects the ids of each entity, nested ones included', () => {
    const w = wantedIds([card, { ...card, id: 'p2', categories: null }], PRODUCT_CARD)
    expect([...w.get('product')!]).toEqual(['p1', 'p2'])
    expect([...w.get('category')!]).toEqual(['c1'])
  })
})

describe('applyTranslations', () => {
  const found = new Map([
    [key('product', 'p1', 'name'), 'हथौड़ा'],
    [key('product', 'p1', 'short_description'), 'छोटा'],
    [key('category', 'c1', 'name'), 'औज़ार'],
    [key('category', 'c0', 'name'), 'हार्डवेयर'],
  ])

  it('lays translations over copies and never touches prices or SKUs', () => {
    const [out] = applyTranslations([card], PRODUCT_CARD, found)
    expect(out.name).toBe('हथौड़ा')
    expect(out.categories.name).toBe('औज़ार')
    expect(out.sku).toBe('HM-500')
    expect(out.base_price).toBe(250)
    expect(out.categories.slug).toBe('tools')
  })

  it('keeps an empty source field empty', () => {
    expect(applyTranslations([card], PRODUCT_CARD, found)[0].short_description).toBe('')
  })

  it('does not mutate the input (cached rows are shared)', () => {
    const input = structuredClone(card)
    applyTranslations([input], PRODUCT_CARD, found)
    expect(input).toEqual(card)
  })

  it('renames columns for a parent category', () => {
    const page = { ...card, categories: { ...card.categories, parent_id: 'c0', parent_name: 'Hardware' } }
    expect(applyTranslations([page], PRODUCT_PAGE, found)[0].categories.parent_name).toBe('हार्डवेयर')
    const cat = { id: 'c1', name: 'Tools', parent_category_id: 'c0', parent_name: 'Hardware' }
    expect(applyTranslations([cat], CATEGORY_PAGE, found)[0]).toMatchObject({ name: 'औज़ार', parent_name: 'हार्डवेयर' })
  })

  it('falls back to the source when nothing was found', () => {
    expect(applyTranslations([card], PRODUCT_CARD, new Map())[0]).toBe(card)
  })

  it('lays the language slug over link rows only', () => {
    const slugs = new Map([[key('product', 'p1', 'slug'), 'हथौड़ा'], [key('category', 'c1', 'slug'), 'औज़ार']])
    const [out] = applyTranslations([card], PRODUCT_CARD, slugs)
    expect(out.slug).toBe('हथौड़ा')
    expect(out.categories.slug).toBe('tools')
    expect(applyTranslations([{ id: 'c1', name: 'Tools', slug: 'tools' }], CATEGORY, slugs)[0].slug).toBe('tools')
  })

  it('lays a lines field over item by item, keeping the source when the count differs', () => {
    const row = { id: 'p1', ai_features: ['Strong', 'Light'] }
    const spec = [{ entity: 'product' as const, fields: ['ai_features'] }]
    expect(applyTranslations([row], spec, new Map([[key('product', 'p1', 'ai_features'), 'मज़बूत\nहल्का']]))[0].ai_features).toEqual(['मज़बूत', 'हल्का'])
    expect(applyTranslations([row], spec, new Map([[key('product', 'p1', 'ai_features'), 'मज़बूत']]))[0]).toBe(row)
  })
})

describe('localizeRows', () => {
  it('reads served translations in one query and the language slugs in another', async () => {
    queryMany.mockImplementation(async (sql: string) =>
      sql.includes('content_slugs')
        ? [{ entity: 'product', entity_id: 'p1', slug: 'हथौड़ा' }]
        : [{ entity: 'product', entity_id: 'p1', field: 'name', text: 'हथौड़ा' }]
    )
    const [out] = await localizeRows([card], 'hi', PRODUCT_CARD)
    expect(out).toMatchObject({ name: 'हथौड़ा', slug: 'हथौड़ा' })
    expect(queryMany).toHaveBeenCalledTimes(2)
    const [sql, params] = queryMany.mock.calls.find(c => String(c[0]).includes('content_translations'))!
    expect(params[0]).toBe('hi')
    expect(params[3]).toEqual(['ready', 'stale'])
  })

  it('reads no slugs for filter rows', async () => {
    queryMany.mockResolvedValue([])
    await localizeRows([{ id: 'c1', name: 'Tools', slug: 'tools' }], 'hi', CATEGORY)
    expect(queryMany).toHaveBeenCalledTimes(1)
  })

  it('still serves translated text when the slug read fails', async () => {
    queryMany.mockImplementation(async (sql: string) => {
      if (sql.includes('content_slugs')) throw new Error('relation does not exist')
      return [{ entity: 'product', entity_id: 'p1', field: 'name', text: 'हथौड़ा' }]
    })
    expect((await localizeRows([card], 'hi', PRODUCT_CARD))[0]).toMatchObject({ name: 'हथौड़ा', slug: 'hammer' })
  })

  it('skips the query with no language or no rows', async () => {
    expect(await localizeRows([card], null, PRODUCT_CARD)).toEqual([card])
    expect(await localizeRows([], 'hi', PRODUCT_CARD)).toEqual([])
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('serves the source when the read fails', async () => {
    queryMany.mockRejectedValue(new Error('relation does not exist'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await localizeRows([card], 'hi', PRODUCT_CARD)).toEqual([card])
  })
})

describe('localizeGroups', () => {
  it('localizes groups and their children with a lookup per level, plus the children slugs', async () => {
    queryMany.mockImplementation(async (_sql: string, params: unknown[]) =>
      (params[1] as string[]).includes('category')
        ? [{ entity: 'category', entity_id: 'c1', field: 'name', text: 'औज़ार' }]
        : [{ entity: 'product', entity_id: 'p1', field: 'name', text: 'हथौड़ा' }]
    )
    const groups = [{ id: 'c1', name: 'Tools', products: [{ id: 'p1', name: 'Hammer' }] }]
    const [g] = await localizeGroups(groups, 'hi', [{ entity: 'category' }], 'products', PRODUCT_CARD)
    expect(g.name).toBe('औज़ार')
    expect(g.products[0].name).toBe('हथौड़ा')
    expect(queryMany).toHaveBeenCalledTimes(3)
  })
})

describe('contentLocaleForRequest', () => {
  it('never localizes staff apps', async () => {
    currentApp.mockReturnValue('admin')
    expect(await contentLocaleForRequest('hi')).toBeNull()
  })

  it('takes an explicit locale, then the forwarded header, then the store default', async () => {
    expect(await contentLocaleForRequest('ta')).toBe('ta')
    headerGet.mockReturnValue('hi')
    expect(await contentLocaleForRequest()).toBe('hi')
    headerGet.mockReturnValue(null)
    expect(await contentLocaleForRequest()).toBeNull()
  })

  it('is null for the content language or one the store does not offer', async () => {
    expect(await contentLocaleForRequest('en')).toBeNull()
    expect(await contentLocaleForRequest('gu')).toBeNull()
    getContentLocales.mockResolvedValue({ source: 'en', targets: [] })
    expect(await contentLocaleForRequest('hi')).toBeNull()
  })

  it('keeps the source on an admin preview', async () => {
    isPreviewRequest.mockReturnValue(true)
    expect(await contentLocaleForRequest('hi')).toBeNull()
  })

  it('contentLocaleFor checks a known locale', async () => {
    expect(await contentLocaleFor('hi')).toBe('hi')
    expect(await contentLocaleFor('en')).toBeNull()
    expect(await contentLocaleFor(undefined)).toBeNull()
  })
})
