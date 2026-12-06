import { describe, it, expect, vi, beforeEach } from 'vitest'

const queryMany = vi.fn()
const getContentLocales = vi.fn()
const getLocale = vi.fn()
vi.mock('react', async () => ({ ...(await vi.importActual<any>('react')), cache: (fn: any) => fn }))
vi.mock('next-intl/server', () => ({ getLocale: () => getLocale() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: (...a: unknown[]) => queryMany(...a) }))
vi.mock('@/lib/service-routing', () => ({ currentApp: () => 'admin' }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: vi.fn() }))
vi.mock('@/lib/i18n/content/source', () => ({ getContentLocales: () => getContentLocales() }))

import {
  STAFF_PRODUCT_LINE,
  STAFF_PRODUCT_NAMED,
  STAFF_PRODUCT_NESTED,
  STAFF_VALUATION_ROW,
  contentLocaleForStaff,
  localizeForStaff,
  localizeListsForStaff,
} from '@/lib/i18n/content/staff'

const hindi = [
  { entity: 'product', entity_id: 'p1', field: 'name', text: 'हथौड़ा' },
  { entity: 'category', entity_id: 'c1', field: 'name', text: 'औज़ार' },
]

beforeEach(() => {
  vi.clearAllMocks()
  getLocale.mockResolvedValue('hi')
  getContentLocales.mockResolvedValue({ source: 'en', targets: ['hi', 'ta'] })
  queryMany.mockResolvedValue(hindi)
})

describe('contentLocaleForStaff', () => {
  it('is the staff language when the store translates into it', async () => {
    expect(await contentLocaleForStaff()).toBe('hi')
  })

  it('is null for the content language, an untranslated one, or when the lookup fails', async () => {
    getLocale.mockResolvedValue('en')
    expect(await contentLocaleForStaff()).toBeNull()
    getLocale.mockResolvedValue('mr')
    expect(await contentLocaleForStaff()).toBeNull()
    getLocale.mockResolvedValue('hi')
    getContentLocales.mockRejectedValue(new Error('down'))
    expect(await contentLocaleForStaff()).toBeNull()
  })
})

describe('localizeForStaff', () => {
  it('words an order line by its product id', async () => {
    const lines = [{ id: 'oi1', product_id: 'p1', product_name: 'Hammer', quantity: 2 }]
    const [line] = await localizeForStaff(lines, STAFF_PRODUCT_LINE)
    expect(line).toEqual({ id: 'oi1', product_id: 'p1', product_name: 'हथौड़ा', quantity: 2 })
    expect(lines[0].product_name).toBe('Hammer')
  })

  it('words a row named by name, a nested product and a valuation row with its category', async () => {
    expect((await localizeForStaff([{ product_id: 'p1', name: 'Hammer' }], STAFF_PRODUCT_NAMED))[0].name).toBe('हथौड़ा')
    expect((await localizeForStaff([{ id: 'r1', products: { id: 'p1', name: 'Hammer', slug: 'hammer' } }], STAFF_PRODUCT_NESTED))[0].products.name).toBe('हथौड़ा')
    const [row] = await localizeForStaff([{ id: 'p1', name: 'Hammer', category_id: 'c1', category_name: 'Tools' }], STAFF_VALUATION_ROW)
    expect(row).toMatchObject({ name: 'हथौड़ा', category_name: 'औज़ार' })
  })

  it('returns the source rows without a lookup for the content language', async () => {
    getLocale.mockResolvedValue('en')
    const rows = [{ product_id: 'p1', product_name: 'Hammer' }]
    expect(await localizeForStaff(rows, STAFF_PRODUCT_LINE)).toBe(rows)
    expect(queryMany).not.toHaveBeenCalled()
  })
})

describe('localizeListsForStaff', () => {
  it('translates several lists in one lookup and hands each back under its key', async () => {
    const out = await localizeListsForStaff(
      { top: [{ product_id: 'p1', name: 'Hammer' }], none: [], more: [{ product_id: 'p1', name: 'Hammer' }, { product_id: 'p9', name: 'Saw' }] },
      STAFF_PRODUCT_NAMED,
    )
    expect(out.top).toEqual([{ product_id: 'p1', name: 'हथौड़ा' }])
    expect(out.none).toEqual([])
    expect(out.more.map(r => r.name)).toEqual(['हथौड़ा', 'Saw'])
    expect(queryMany).toHaveBeenCalledTimes(1)
  })
})
