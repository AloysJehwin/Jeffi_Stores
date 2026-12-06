import { describe, it, expect, vi, beforeEach } from 'vitest'

// The live SiteData lays the visitor's language over the store's text; slugs stay the store's own.
const h = vi.hoisted(() => ({
  queryMany: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []),
  queryOne: vi.fn(async (..._a: unknown[]): Promise<unknown> => null),
  productsFor: vi.fn(),
  categoriesFor: vi.fn(),
  reviewsFor: vi.fn(),
  listActiveOffers: vi.fn(),
  listBrandsWithCounts: vi.fn(),
  localizeRows: vi.fn(async (rows: unknown[]) => rows),
  localizeOne: vi.fn(async (row: unknown) => row ?? null),
  termTranslations: vi.fn(async () => new Map<string, string>()),
  localizeReviews: vi.fn(async (rows: unknown[]) => rows),
}))
vi.mock('@/lib/shared/db', () => ({ queryMany: h.queryMany, queryOne: h.queryOne, query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/site/composed-data', () => ({
  productsFor: h.productsFor,
  categoriesFor: h.categoriesFor,
  brandsFor: vi.fn(async () => []),
  reviewsFor: h.reviewsFor,
  REVIEW_QUOTE_PRODUCT: [{ entity: 'product', id: 'productId', columns: { name: 'productName' }, fields: ['name'] }],
}))
vi.mock('@/lib/i18n/content/entities/catalog-read', () => ({ readerLocale: async () => 'hi', localizeReviews: h.localizeReviews }))
vi.mock('@/lib/catalog/product-offers', () => ({ listActiveOffers: h.listActiveOffers }))
vi.mock('@/lib/catalog/storefront-counts', () => ({ listBrandsWithCounts: h.listBrandsWithCounts }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: async () => ({ gstEnabled: false }), getStoreIdentity: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({ storeAddressLine: async () => '' }))
vi.mock('@/lib/i18n/content/site-content', () => ({ shopperStorefrontContent: vi.fn() }))
vi.mock('@/lib/i18n/content/overlay', () => ({
  CATEGORY: [{ entity: 'category' }],
  contentLocaleForRequest: async () => 'hi',
  localizeRows: h.localizeRows,
  localizeOne: h.localizeOne,
}))
vi.mock('@/lib/i18n/content/entities/catalog-terms', () => ({
  termTranslations: h.termTranslations,
  termLabel: (map: Map<string, string>, text: string) => map.get(text) ?? text,
}))

import { dbSiteData } from '@/lib/site/data/db'
import { loadBrandIndex, loadCategoryPage } from '@/lib/site/data/taxonomy'

type Spec = { entity: string; slug?: boolean }
const specsOf = (call: unknown[]) => call[2] as Spec[]
const kettle = { id: 'p1', name: 'Kettle', slug: 'kettle', base_price: 500, stock_quantity: 3, categories: { id: 'c1', name: 'Kitchen', slug: 'kitchen' } }

beforeEach(() => {
  vi.clearAllMocks()
  h.localizeRows.mockImplementation(async (rows: unknown[]) => rows)
  h.localizeOne.mockImplementation(async (row: unknown) => row ?? null)
})

describe('dbSiteData in the visitor language', () => {
  it('translates product cards and keeps their links on the store slug', async () => {
    h.productsFor.mockResolvedValueOnce([kettle])
    h.localizeRows.mockImplementationOnce(async (rows: unknown[]) => (rows as (typeof kettle)[]).map(r => ({ ...r, name: 'केतली' })))
    const [card] = await dbSiteData().products({ sort: 'new', limit: 4 })
    expect(card).toMatchObject({ name: 'केतली', url: '/products/kettle' })
    const call = h.localizeRows.mock.calls[0] as unknown[]
    expect(call[1]).toBe('hi')
    expect(specsOf(call).map(s => s.entity)).toEqual(['product', 'category'])
    expect(specsOf(call).some(s => s.slug)).toBe(false)
  })

  it('translates the product page text and its attribute names and values', async () => {
    h.productsFor.mockResolvedValueOnce([{ ...kettle, description: 'Steel kettle', specifications: { Material: 'Steel' } }])
    h.localizeOne.mockImplementationOnce(async (row: unknown) => ({ ...(row as object), description: 'स्टील केतली' }))
    h.termTranslations.mockResolvedValueOnce(new Map([['Material', 'सामग्री'], ['Steel', 'स्टील']]))
    const page = await dbSiteData().product('kettle')
    expect(page).toMatchObject({ description: 'स्टील केतली', attributes: [{ name: 'सामग्री', value: 'स्टील' }], url: '/products/kettle' })
    expect(h.termTranslations).toHaveBeenCalledWith(['Material', 'Steel'], 'hi')
  })

  it('translates offers after the limit and categories as filter values', async () => {
    h.listActiveOffers.mockResolvedValueOnce([
      { id: 'o1', slug: 'diwali', title: 'Diwali sale' },
      { id: 'o2', slug: 'winter', title: 'Winter sale' },
    ])
    await dbSiteData().offers({ limit: 1 })
    expect(h.localizeRows).toHaveBeenLastCalledWith([{ id: 'o1', slug: 'diwali', title: 'Diwali sale' }], 'hi', [{ entity: 'offer' }])

    h.categoriesFor.mockResolvedValueOnce([{ id: 'c1', name: 'Kitchen', slug: 'kitchen', image_url: 'https://cdn.example.com/k.jpg' }])
    await dbSiteData().categories({ parent: null, limit: 4 })
    expect(h.localizeRows).toHaveBeenLastCalledWith(expect.any(Array), 'hi', [{ entity: 'category' }])
  })

  it("translates review quotes and their product's name, keeping the store's link", async () => {
    h.reviewsFor.mockResolvedValueOnce([{ id: 'r1', rating: 5, title: 'Great', comment: 'Boils fast and pours well', author: 'A', productId: 'p1', productName: 'Kettle', productSlug: 'kettle' }])
    h.localizeRows.mockImplementationOnce(async (rows: unknown[]) => (rows as object[]).map(r => ({ ...r, productName: 'केतली' })))
    const [quote] = await dbSiteData().reviews({ minRating: 4, limit: 3 })
    expect(quote).toMatchObject({ productName: 'केतली', productUrl: '/products/kettle' })
    expect(h.localizeReviews).toHaveBeenCalledWith([expect.objectContaining({ id: 'r1' })], 'hi')
    const specs = specsOf(h.localizeRows.mock.calls[0] as unknown[]) as unknown as { id?: string }[]
    expect(specs[0]).toMatchObject({ entity: 'product', id: 'productId' })
  })
})

describe('taxonomy loaders in the visitor language', () => {
  it('translates the category, its parent name, subcategories and FAQs', async () => {
    h.queryOne.mockResolvedValueOnce({ id: 'c2', name: 'Kettles', slug: 'kettles', parent_category_id: 'c1', parent_name: 'Kitchen', parent_slug: 'kitchen' })
    h.localizeOne.mockImplementationOnce(async (row: unknown) => ({ ...(row as object), name: 'केतलियाँ', parent_name: 'रसोई' }))
    const view = await loadCategoryPage('kettles')
    expect(view).toMatchObject({ name: 'केतलियाँ', parentName: 'रसोई', url: '/categories/kettles', parentUrl: '/categories/kitchen' })
    const [, , rowSpecs] = h.localizeOne.mock.calls[0] as unknown[]
    expect((rowSpecs as Spec[]).some(s => s.slug)).toBe(false)
    const entities = h.localizeRows.mock.calls.map(c => specsOf(c as unknown[])[0].entity)
    expect(entities).toEqual(expect.arrayContaining(['category', 'category_faq']))
  })

  it('translates the brand index', async () => {
    h.listBrandsWithCounts.mockResolvedValueOnce([{ id: 'b1', name: 'Prestige', slug: 'prestige', tagline: 'Since 1955', description: null, logo_url: null, is_featured: true, product_count: 4 }])
    h.localizeRows.mockImplementationOnce(async (rows: unknown[]) => (rows as object[]).map(r => ({ ...r, tagline: '1955 से' })))
    const [brand] = await loadBrandIndex()
    expect(brand).toMatchObject({ name: 'Prestige', tagline: '1955 से', url: '/brands/prestige' })
    expect(specsOf(h.localizeRows.mock.calls[0] as unknown[])[0].entity).toBe('brand')
  })
})
