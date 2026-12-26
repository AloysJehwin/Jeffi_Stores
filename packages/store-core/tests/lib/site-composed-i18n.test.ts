import { describe, it, expect, vi, beforeEach } from 'vitest'

// A composed block's data nodes in the visitor's language, read once per load; admin, previews and a one-language
// store (no locale) keep the store's words.
const h = vi.hoisted(() => ({
  queryMany: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []),
  getProductCards: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []),
  listActiveOffers: vi.fn(async (): Promise<unknown[]> => []),
  locale: vi.fn(async (): Promise<string | null> => 'hi'),
  localizeRows: vi.fn(async (rows: unknown[], ..._a: unknown[]) => rows),
  localizeReviews: vi.fn(async (rows: unknown[], ..._a: unknown[]) => rows),
  withLinkSlugs: vi.fn(async (_e: string, rows: unknown[], ..._a: unknown[]) => rows),
}))
vi.mock('@/lib/shared/db', () => ({ queryMany: h.queryMany, queryOne: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: async () => ({ gstEnabled: true }) }))
vi.mock('@/lib/catalog/product-cards', () => ({ getProductCards: h.getProductCards }))
vi.mock('@/lib/catalog/product-offers', () => ({ listActiveOffers: h.listActiveOffers }))
vi.mock('@/lib/i18n/content/overlay', () => ({
  CATEGORY: [{ entity: 'category' }],
  PRODUCT_CARD: [{ entity: 'product', slug: true }],
  contentLocaleForRequest: h.locale,
  localizeRows: h.localizeRows,
}))
vi.mock('@/lib/i18n/content/entities/commerce', () => ({ OFFER: [{ entity: 'offer' }] }))
vi.mock('@/lib/i18n/content/entities/catalog-read', () => ({
  readerLocale: async () => 'hi',
  localizeReviews: h.localizeReviews,
  withLinkSlugs: h.withLinkSlugs,
}))

import { REVIEW_QUOTE_PRODUCT, loadComposedData, reviewsFor } from '@/lib/site/composed-data'

const tree = {
  kind: 'section',
  children: [
    { kind: 'products', query: { sort: 'new', limit: 4 } },
    { kind: 'categories', query: { parent: null, limit: 4 } },
    { kind: 'review', query: { minRating: 4, limit: 3 } },
    { kind: 'offers', query: { limit: 1 } },
  ],
} as never

const review = { id: 'r1', rating: 5, title: 'Great', comment: 'Boils fast and pours well', product_id: 'p1', product_name: 'Kettle', product_slug: 'kettle', first_name: 'Asha', last_name: 'R' }

beforeEach(() => {
  vi.clearAllMocks()
  h.locale.mockResolvedValue('hi')
  h.localizeRows.mockImplementation(async (rows: unknown[]) => rows)
  h.queryMany.mockImplementation(async (sql: unknown) =>
    String(sql).includes('product_reviews') ? [review] : [{ id: 'c1', name: 'Kitchen', slug: 'kitchen', image_url: null }])
  h.getProductCards.mockResolvedValue([{ id: 'p1', name: 'Kettle', slug: 'kettle' }])
  h.listActiveOffers.mockResolvedValue([{ id: 'o1', title: 'Diwali sale' }, { id: 'o2', title: 'Winter sale' }])
})

describe('reviewsFor', () => {
  it("carries the product's id for its name's translation", async () => {
    h.queryMany.mockResolvedValueOnce([review])
    const [quote] = await reviewsFor({ minRating: 4, limit: 3 } as never)
    expect(quote).toMatchObject({ productId: 'p1', productName: 'Kettle', productSlug: 'kettle', author: 'Asha R.' })
  })
})

describe('loadComposedData in the visitor language', () => {
  it('lays the language over every data node, reading the locale once', async () => {
    const data = await loadComposedData(tree)
    expect(h.locale).toHaveBeenCalledTimes(1)
    const specsFor = (entity: string) => h.localizeRows.mock.calls.find(c => (c[2] as { entity: string }[])[0].entity === entity)
    expect(specsFor('product')?.[1]).toBe('hi')
    expect(specsFor('category')?.[1]).toBe('hi')
    expect(specsFor('offer')?.[0]).toEqual([{ id: 'o1', title: 'Diwali sale' }])
    expect(h.localizeRows).toHaveBeenCalledWith([expect.objectContaining({ productId: 'p1' })], 'hi', REVIEW_QUOTE_PRODUCT)
    expect(h.localizeReviews).toHaveBeenCalledWith([expect.objectContaining({ id: 'r1' })], 'hi')
    expect(h.withLinkSlugs).toHaveBeenCalledWith('category', [expect.objectContaining({ id: 'c1' })], 'hi')
    expect(Object.keys(data)).toEqual(['0.0', '0.1', '0.2', '0.3'])
  })

  it("translates a review quote's product name", async () => {
    h.localizeRows.mockImplementation(async (rows: unknown[], _l: unknown, specs: unknown) =>
      specs === REVIEW_QUOTE_PRODUCT ? (rows as object[]).map(r => ({ ...r, productName: 'केतली' })) : rows)
    const data = await loadComposedData(tree)
    expect(data['0.2']).toEqual([expect.objectContaining({ productName: 'केतली', productSlug: 'kettle' })])
  })

  it('keeps a node whose overlay read fails from taking the block down', async () => {
    h.locale.mockRejectedValueOnce(new Error('no request'))
    const data = await loadComposedData(tree)
    expect(data['0.0']).toEqual([{ id: 'p1', name: 'Kettle', slug: 'kettle' }])
  })
})
