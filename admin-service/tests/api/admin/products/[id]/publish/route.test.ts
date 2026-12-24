import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))
import { NextRequest } from 'next/server'

vi.mock('@/lib/i18n/content/save', () => ({ trackTranslations: vi.fn(async () => vi.fn(async () => {})) }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(() => true) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), query: vi.fn() }))
// Lock bookkeeping is out of scope here: run the create-draft publish write straight on the pool.
vi.mock('@/lib/admin/draft-locks', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/admin/draft-locks')>()
  const { query } = await import('@/lib/shared/db')
  return { ...actual, withDraftPublish: async (_a: unknown, _t: unknown, _i: unknown, fn: any) => fn({ query }) }
})
vi.mock('@/lib/catalog/product-draft', () => {
  class OpenOrdersBlockError extends Error {}
  class UnitChangeBlockedError extends Error {}
  return {
    publishProductDraft: vi.fn(async () => {}),
    openOrdersForProduct: vi.fn(async () => []),
    OpenOrdersBlockError,
    UnitChangeBlockedError,
  }
})

import { POST } from '@admin/app/api/(admin)/admin/products/[id]/publish/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { queryOne, query } from '@/lib/shared/db'
import { publishProductDraft, UnitChangeBlockedError } from '@/lib/catalog/product-draft'
import { ProductValidationError } from '@/lib/catalog/product-validation'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const ID = 'p1'
const call = () =>
  POST(new NextRequest(`http://localhost/api/admin/products/${ID}/publish`, { method: 'POST' }), {
    params: Promise.resolve({ id: ID }),
  })

const product = {
  name: 'Drill',
  category_id: 'c1',
  base_price: '100',
  mrp: '120',
  gst_percentage: '18',
  has_variants: false,
  is_digital: false,
  weight_grams: 200,
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a', role: 'admin', scopes: [] } as any)
  vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
})

describe('POST /api/admin/products/[id]/publish — create-draft', () => {
  beforeEach(() => {
    vi.mocked(queryOne).mockImplementation((async (sql: string) =>
      String(sql).includes('FROM product_drafts') ? null : { id: ID }) as any)
  })

  it('blocks an incomplete draft with the same rules as the form', async () => {
    vi.mocked(query).mockImplementation((async (sql: string) =>
      String(sql).includes('FROM products')
        ? { rows: [{ ...product, category_id: null, weight_grams: null }] }
        : { rows: [] }) as any)
    const res = await call()
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/^Cannot publish yet: Category is required\./)
    expect(body.details).toContain('Shipping weight is required and must be greater than 0.')
    expect(vi.mocked(query).mock.calls.some(c => String(c[0]).startsWith('UPDATE products'))).toBe(false)
  })

  it('names the prices in the store\'s words', async () => {
    vi.mocked(query).mockImplementation((async (sql: string) =>
      String(sql).includes('FROM products') ? { rows: [{ ...product, base_price: '200' }] } : { rows: [] }) as any)
    expect((await (await call()).json()).details.join(' ')).toContain('cannot be higher than MRP (₹120)')
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    const abroad = (await (await call()).json()).details.join(' ')
    expect(abroad).toContain('cannot be higher than the list price (€120.00)')
    expect(abroad).not.toContain('cannot be higher than MRP (₹120)')
  })

  it('publishes a complete draft: is_draft=false, is_active=true', async () => {
    vi.mocked(query).mockImplementation((async (sql: string) =>
      String(sql).includes('FROM products') ? { rows: [product] } : { rows: [] }) as any)
    const res = await call()
    expect(res.status).toBe(200)
    expect(vi.mocked(query).mock.calls.some(c => String(c[0]).includes('SET is_draft = false, is_active = true'))).toBe(
      true
    )
  })
})

describe('POST /api/admin/products/[id]/publish — edit-draft', () => {
  beforeEach(() => {
    // The admin's open draft of the product (drafts have their own id).
    vi.mocked(queryOne).mockResolvedValue({ id: 'd1', product_id: ID } as any)
  })

  it('publishes and activates', async () => {
    expect((await call()).status).toBe(200)
    expect(publishProductDraft).toHaveBeenCalledWith(ID, expect.objectContaining({ activate: true, draftId: 'd1' }))
  })

  it('maps fixable problems to 400 and unit blocks to 409', async () => {
    vi.mocked(publishProductDraft).mockRejectedValueOnce(new ProductValidationError('SKU "X" is already used'))
    let res = await call()
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('SKU "X" is already used')

    vi.mocked(publishProductDraft).mockRejectedValueOnce(new (UnitChangeBlockedError as any)('stock exists'))
    res = await call()
    expect(res.status).toBe(409)

    vi.mocked(publishProductDraft).mockRejectedValueOnce(new Error('db down'))
    res = await call()
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('db down')
  })
})
