import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  queryOne: vi.fn(),
  client: { query: vi.fn() },
  region: null as null | Record<string, unknown>,
}))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: h.queryOne,
  queryMany: vi.fn(async () => []),
  withTransaction: (fn: (c: typeof h.client) => unknown) => fn(h.client),
}))
vi.mock('@/lib/catalog/site-controls', () => ({ invalidateSiteControlsCache: vi.fn() }))
vi.mock('@/lib/warehouses/provider-sync', () => ({
  deactivateWarehouseAtProviders: vi.fn(async () => {}),
  setDefaultAtProviders: vi.fn(async () => {}),
  syncWarehouseToProviders: vi.fn(async () => []),
}))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => h.region ?? INDIA_REGION }
})

import { createWarehouse } from '@/lib/warehouses/warehouses'
import { defaultsForCountry } from '@/lib/region/store-region'

const wh = { id: 'w1', name: 'Main', code: 'MAIN', is_active: true, is_default: false }
const inserted = () => h.client.query.mock.calls.find(c => /^\s*INSERT INTO warehouses/.test(String(c[0])))?.[1] as unknown[]

// A warehouse saved without a country gets the store's, written as India's is: by its English name.
describe('createWarehouse country', () => {
  beforeEach(() => {
    h.region = null
    h.queryOne.mockReset().mockResolvedValueOnce(null).mockResolvedValueOnce({ n: 1 })
    h.client.query.mockReset().mockImplementation(async (sql: string) => (/warehouses/.test(sql) && !/shelf_locations/.test(sql) ? { rows: [wh] } : { rows: [] }))
  })

  it('writes India in an Indian store', async () => {
    await createWarehouse({ name: 'Main' })
    expect(inserted()).toContain('India')
  })

  it("writes the store's country abroad, and keeps a country given", async () => {
    h.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    await createWarehouse({ name: 'Berlin' })
    expect(inserted()).toContain('Germany')
    expect(inserted()).not.toContain('India')

    h.client.query.mockClear()
    h.queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ n: 1 })
    await createWarehouse({ name: 'Vienna', country: 'Austria' })
    expect(inserted()).toContain('Austria')
    expect(inserted()).not.toContain('Germany')
  })
})
