import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/crypto/token-cipher', () => ({ decryptToken: (s: string) => `dec:${s}`, encryptToken: (s: string) => `enc:${s}` }))
vi.mock('@/lib/tenant-registry', () => ({ getTenantSocialAccounts: vi.fn() }))
vi.mock('@/lib/social/accounts', () => ({ authFor: vi.fn(async () => null) }))
vi.mock('@/lib/import/jobs', () => ({ PLATFORM_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/catalog/product-media', () => ({ loadProductMediaMany: vi.fn(async () => new Map()), resolveImageUrls: () => [] }))
vi.mock('@/lib/channels/brand-approvals', () => ({ loadBrandGate: vi.fn(async () => ({ allows: () => true })) }))
vi.mock('@/lib/shared/customer-links', () => ({ catalogBaseUrl: vi.fn(async () => 'https://shop.test') }))

import { getTenantSocialAccounts } from '@/lib/tenant-registry'
import { authFor } from '@/lib/social/accounts'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import {
  CatalogError,
  batchCatalog,
  catalogAccess,
  catalogSummary,
  deleteCatalogItem,
  lacksCatalogScope,
  listCatalogItems,
  listCatalogs,
  mapProductsToItems,
  saveCatalog,
  savedCatalog,
  syncProducts,
} from '@/lib/social/catalog'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let handler: (url: string, init: RequestInit) => Response
const calls: { url: string; init: RequestInit }[] = []
const access = { pageId: 'p1', token: 'tok', scopes: ['catalog_management'] }

beforeEach(() => {
  vi.clearAllMocks()
  calls.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => (calls.push({ url, init }), handler(url, init))))
})
afterEach(() => vi.unstubAllGlobals())

describe('catalogAccess', () => {
  it('reads the Facebook row and flags a missing scope', async () => {
    vi.mocked(getTenantSocialAccounts).mockResolvedValue([{ provider: 'facebook', page_id: 'p1', access_token_enc: 'x', granted_scopes: ['pages_show_list'] }] as any)
    const a = await catalogAccess('t1')
    expect(a).toEqual({ pageId: 'p1', token: 'dec:x', scopes: ['pages_show_list'] })
    expect(lacksCatalogScope(a!)).toBe(true)
    expect(lacksCatalogScope({ ...a!, scopes: null })).toBe(false)
  })
  it('is null without a Facebook connection', async () => {
    vi.mocked(getTenantSocialAccounts).mockResolvedValue([])
    expect(await catalogAccess('t1')).toBeNull()
  })
})

describe('listCatalogs', () => {
  it('merges business owned and client catalogs with the page ones', async () => {
    handler = url => {
      if (url.includes('/p1?')) return json({ business: { id: 'b1' } })
      if (url.includes('/b1/owned_product_catalogs')) return json({ data: [{ id: 'c1', name: 'One' }] })
      if (url.includes('/b1/client_product_catalogs')) return json({ data: [{ id: 'c2', name: 'Two', product_count: 4 }] })
      if (url.includes('/p1/product_catalogs')) return json({ data: [{ id: 'c1', name: 'One' }] })
      return json({}, 404)
    }
    expect(await listCatalogs(access)).toEqual([
      { id: 'c1', name: 'One', productCount: undefined },
      { id: 'c2', name: 'Two', productCount: 4 },
    ])
  })
  it('falls back to the page edge without a business', async () => {
    handler = url => (url.includes('/p1/product_catalogs') ? json({ data: [{ id: 'c9', name: 'Nine' }] }) : json({ error: { message: 'nope', code: 100 } }, 400))
    expect((await listCatalogs(access)).map(c => c.id)).toEqual(['c9'])
  })
  it('reports a permission error', async () => {
    handler = () => json({ error: { message: 'Missing permission', code: 200 } }, 403)
    await expect(listCatalogs(access)).rejects.toMatchObject({ code: 'permission', status: 403 })
  })
})

describe('summary, items and batch', () => {
  it('reads name and product count', async () => {
    handler = () => json({ name: 'Shop', product_count: 12 })
    expect(await catalogSummary('c1', 'tok')).toEqual({ id: 'c1', name: 'Shop', productCount: 12 })
    expect(calls[0].url).toContain('/c1?fields=name%2Cproduct_count')
  })
  it('maps catalog items', async () => {
    handler = () => json({ data: [{ retailer_id: 'SKU1', name: 'A', price: '₹10.00', availability: 'in stock', image_url: 'i', url: 'u' }] })
    expect(await listCatalogItems('c1', 'tok')).toEqual([{ retailerId: 'SKU1', name: 'A', price: '₹10.00', availability: 'in stock', imageUrl: 'i', url: 'u' }])
  })
  it('posts items_batch as PRODUCT_ITEM in chunks', async () => {
    handler = () => json({ handles: ['h'] })
    const reqs = Array.from({ length: 501 }, (_, i) => ({ method: 'UPDATE' as const, data: { id: `S${i}` } }))
    const r = await batchCatalog('c1', 'tok', reqs)
    expect(r.sent).toBe(501)
    expect(calls).toHaveLength(2)
    const body = new URLSearchParams(String(calls[0].init.body))
    expect(calls[0].url).toContain('/c1/items_batch')
    expect(body.get('item_type')).toBe('PRODUCT_ITEM')
    expect(JSON.parse(body.get('requests')!)).toHaveLength(500)
  })
  it('deletes by retailer id', async () => {
    handler = () => json({ handles: ['h'] })
    await deleteCatalogItem('c1', 'tok', 'SKU1')
    expect(JSON.parse(new URLSearchParams(String(calls[0].init.body)).get('requests')!)).toEqual([{ method: 'DELETE', data: { id: 'SKU1' } }])
  })
  it('throws CatalogError on Graph errors', async () => {
    handler = () => json({ error: { message: 'bad', code: 100 } }, 400)
    await expect(catalogSummary('c1', 'tok')).rejects.toBeInstanceOf(CatalogError)
  })
})

describe('mapProductsToItems', () => {
  it('maps a simple product and a variant product, skipping imageless ones', () => {
    const items = mapProductsToItems(
      [
        { id: '1', sku: 'A', slug: 'a', name: 'Alpha', base_price: 80, mrp: 100, stock_status: 'In Stock', product_images: [{ image_url: 'img', is_primary: true }], brands: { name: 'B' } },
        { id: '2', sku: 'G', slug: 'g', name: 'Group', has_variants: true, product_images: [{ image_url: 'img2' }], product_variants: [{ id: 'v', sku: 'G-S', variant_name: 'S', price: 50, stock_status: 'Out of Stock' }] },
        { id: '3', sku: 'N', slug: 'n', name: 'NoImg', base_price: 5, product_images: [] },
      ],
      'https://shop.test'
    )
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ id: 'A', price: '100.00 INR', sale_price: '80.00 INR', availability: 'in stock', link: 'https://shop.test/products/a', brand: 'B' })
    expect(items[1]).toMatchObject({ id: 'G-S', item_group_id: 'G', availability: 'out of stock', link: 'https://shop.test/products/g?sku=G-S' })
  })

  it("prices items in the store's currency", () => {
    const items = mapProductsToItems(
      [{ id: '1', sku: 'A', slug: 'a', name: 'Alpha', base_price: 19.9, mrp: 24.5, stock_status: 'In Stock', product_images: [{ image_url: 'img', is_primary: true }] }],
      'https://shop.test',
      new Map(),
      'EUR'
    )
    expect(items[0]).toMatchObject({ price: '24.50 EUR', sale_price: '19.90 EUR' })
  })
})

describe('syncProducts', () => {
  const img = [{ image_url: 'img', is_primary: true }]
  const plain = { id: '11111111-1111-4111-8111-111111111111', sku: 'A', slug: 'a', name: 'Alpha', base_price: 80, product_images: img }
  const options = {
    id: '22222222-2222-4222-8222-222222222222', sku: 'G', slug: 'g', name: 'Group', has_variants: true, product_images: img,
    product_variants: [{ id: 'v1', sku: 'G-S', variant_name: 'S', price: 50 }, { id: 'v2', sku: 'G-L', variant_name: 'L', price: 60 }],
  }
  const requests = () => JSON.parse(new URLSearchParams(String(calls.at(-1)!.init.body)).get('requests')!).map((r: any) => [r.method, r.data.id])

  it('sends what the store lists on Meta and takes the rest down', async () => {
    handler = () => json({ handles: ['h'] })
    vi.mocked(queryMany).mockImplementation((async (sql: string) =>
      sql.includes('FROM channel_products')
        ? [
            { product_id: plain.id, variant_id: null, sub_variant_id: null, listed: false },
            { product_id: options.id, variant_id: 'v1', sub_variant_id: null, listed: false },
          ]
        : [plain, options]) as any)
    expect(await syncProducts('c1', 'tok', [plain.id, options.id])).toEqual({ sent: 1, removed: 2, handles: ['h'] })
    expect(requests()).toEqual([['UPDATE', 'G-L'], ['DELETE', 'A'], ['DELETE', 'G-S']])
  })
  it('sends everything as long as nobody chose, and nothing for an empty list', async () => {
    handler = () => json({ handles: ['h'] })
    vi.mocked(queryMany).mockImplementation((async (sql: string) => (sql.includes('FROM channel_products') ? [] : [plain, options])) as any)
    expect(await syncProducts('c1', 'tok')).toEqual({ sent: 3, removed: 0, handles: ['h'] })
    expect(await syncProducts('c1', 'tok', [])).toEqual({ sent: 0, removed: 0, handles: [] })
    expect(calls).toHaveLength(1)
  })
})

describe('saved catalog', () => {
  it('round-trips through site_settings', async () => {
    await saveCatalog({ id: 'c1', name: 'One' })
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['meta_catalog', JSON.stringify({ id: 'c1', name: 'One' })])
    vi.mocked(queryOne).mockResolvedValue({ value: JSON.stringify({ id: 'c1', name: 'One' }) })
    expect(await savedCatalog()).toEqual({ id: 'c1', name: 'One' })
    vi.mocked(queryOne).mockResolvedValue(null)
    expect(await savedCatalog()).toBeNull()
  })

  it("reads the flagship's connection under the platform key", async () => {
    vi.mocked(getTenantSocialAccounts).mockResolvedValue([])
    expect(await catalogAccess(null)).toBeNull()
    expect(getTenantSocialAccounts).toHaveBeenCalledWith('00000000-0000-0000-0000-000000000000')
    vi.mocked(authFor).mockResolvedValueOnce({ accessToken: 'envtok', targetId: 'pg9' } as any)
    expect(await catalogAccess(null)).toEqual({ pageId: 'pg9', token: 'envtok', scopes: null })
  })
})
