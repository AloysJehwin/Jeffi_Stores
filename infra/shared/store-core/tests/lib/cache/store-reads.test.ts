// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  tenant: null as null | { tenantId: string; slug: string },
  active: true,
  getOrSet: vi.fn(async (_key: string, _ttl: number, load: () => Promise<unknown>, _opts: any) => load()),
  queryMany: vi.fn(async () => [] as any[]),
  queryOne: vi.fn(async () => null as any),
}))
vi.mock('@/lib/shared/db', () => ({
  resolveRequestTenant: async () => h.tenant,
  queryMany: h.queryMany,
  queryOne: h.queryOne,
}))
vi.mock('@/lib/cache/index', () => ({ getOrSet: h.getOrSet, cacheActive: () => h.active }))
vi.mock('@/lib/cache', () => ({ getOrSet: h.getOrSet, cacheActive: () => h.active }))

import { cachedStoreRead } from '@/lib/cache/scope'
import { cacheableListingParams, cachedListingPage, cachedProductRow, cachedRelatedProducts, facetKeyParams } from '@/lib/catalog/catalog-cache'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'

const OPTS = { ttl: 60, domains: ['catalog' as const] }

beforeEach(() => {
  h.tenant = null
  h.active = true
  h.getOrSet.mockClear()
  h.queryMany.mockClear()
})
afterEach(() => {
  delete process.env.SERVICE_TENANT_SLUG
})

describe('cachedStoreRead', () => {
  it('keys and tags by the store', async () => {
    h.tenant = { tenantId: 't1', slug: 'one' }
    await cachedStoreRead('ns', {}, OPTS, async () => 1)
    h.tenant = { tenantId: 't2', slug: 'two' }
    await cachedStoreRead('ns', {}, OPTS, async () => 2)
    const [first, second] = h.getOrSet.mock.calls
    expect(first[0]).toMatch(/^t1:ns:/)
    expect(second[0]).toMatch(/^t2:ns:/)
    expect(first[3].tags).toEqual(['store:t1:catalog'])
    // A background refresh runs as the same store.
    expect(await second[3].background(async () => getCurrentTenant()?.tenantId)).toBe('t2')
  })

  it('does not cache in a store pod that has no store, or when off', async () => {
    process.env.SERVICE_TENANT_SLUG = 'one'
    expect(await cachedStoreRead('ns', {}, OPTS, async () => 'db')).toBe('db')
    delete process.env.SERVICE_TENANT_SLUG
    h.active = false
    expect(await cachedStoreRead('ns', {}, OPTS, async () => 'db')).toBe('db')
    expect(h.getOrSet).not.toHaveBeenCalled()
  })
})

describe('catalog policy', () => {
  it('keys only bounded listing params', () => {
    expect(cacheableListingParams({ category: 'tools', page: '2', search: '' })).toEqual({ category: 'tools', page: '2' })
    expect(cacheableListingParams({ search: 'drill' })).toBeNull()
    expect(cacheableListingParams({ minPrice: '10' })).toBeNull()
    expect(cacheableListingParams({ utm_source: 'x' })).toBeNull()
    expect(cacheableListingParams({ sort: 'stock' })).toBeNull()
    expect(cacheableListingParams({ page: '6' })).toBeNull()
    expect(cacheableListingParams({ category: 'x'.repeat(121) })).toBeNull()
    expect(cacheableListingParams({ category: 'tools,zz' })).toBeNull()
    expect(cacheableListingParams({ category: 'tools', brand: 'acme' })).toBeNull()
    expect(cacheableListingParams({ dir: 'sideways' })).toBeNull()
    expect(cacheableListingParams({ view: 'table', sort: 'newest', order: 'desc' })).toEqual({ sort: 'newest', order: 'desc' })
    expect(facetKeyParams({ search: 'drill', brand: 'acme' })).toEqual({ category: '', brand: 'acme' })
    expect(facetKeyParams({ category: 'tools', brand: 'acme' })).toBeNull()
  })

  it('lays live stock over a cached listing page', async () => {
    h.getOrSet.mockResolvedValueOnce({ products: [{ id: 'p1', stock_status: 'In Stock' }], total: 1 })
    h.queryMany.mockResolvedValueOnce([{ id: 'p1', inventory_quantity: '0', stock_status: 'Out of Stock', variant_stock_total: '0' }])
    const load = vi.fn()
    const page = await cachedListingPage({}, async () => true, load)
    expect(page.products[0].stock_status).toBe('Out of Stock')
    expect(load).not.toHaveBeenCalled()
  })

  it('keeps related products per product for minutes, with live stock', async () => {
    h.tenant = { tenantId: 't1', slug: 'one' }
    h.getOrSet.mockResolvedValueOnce([{ id: 'p2', stock_status: 'In Stock' }])
    h.queryMany.mockResolvedValueOnce([{ id: 'p2', inventory_quantity: '0', stock_status: 'Out of Stock', variant_stock_total: '0' }])
    const load = vi.fn()
    const rows = await cachedRelatedProducts({ productId: 'p1', gstEnabled: true }, load)
    expect(rows[0].stock_status).toBe('Out of Stock')
    expect(load).not.toHaveBeenCalled()
    const [key, ttl, , opts] = h.getOrSet.mock.calls[0]
    expect(key).toMatch(/^t1:product\.related:/)
    expect(ttl).toBe(300)
    expect(opts.tags).toEqual(['store:t1:catalog'])
  })

  it('reads best sellers straight through', async () => {
    const load = vi.fn(async () => [{ id: 'p1' }])
    await cachedProductRow({ source: 'best_sellers', limit: 8, categorySlug: null, gstEnabled: true }, load)
    expect(h.getOrSet).not.toHaveBeenCalled()
  })
})
