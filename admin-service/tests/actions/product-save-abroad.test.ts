import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { digest: `NEXT_REDIRECT;${url}` })
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: vi.fn(async () => 'localhost') }))
vi.mock('@/lib/shared/admin-path', () => ({ ap: (p: string) => p }))
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: vi.fn(async () => null) }))
vi.mock('@/lib/catalog/product-action-auth', () => ({ productsWriteError: vi.fn(async () => null) }))
vi.mock('@/lib/catalog/product-draft', () => ({
  publishProductDraft: vi.fn(async () => {}),
  openOrdersForProduct: vi.fn(async () => []),
}))
vi.mock('@/lib/catalog/sku', () => ({
  generateProductSku: vi.fn(async () => 'GEN-001'),
  generateVariantSku: (sku: string, name: string) => `${sku}-${name.toUpperCase().replace(/[^A-Z0-9]/g, '')}`,
}))
vi.mock('@/lib/shared/google-sheets', () => ({ syncProductToSheet: vi.fn(async () => {}) }))
vi.mock('@/lib/merchant/sync', () => ({ syncProductToMerchant: vi.fn(async () => {}) }))
vi.mock('@/lib/amazon/sync', () => ({ syncProductToAmazon: vi.fn(async () => {}) }))
vi.mock('@/lib/i18n/content/save', () => ({ trackTranslations: vi.fn(async () => vi.fn(async () => {})) }))
vi.mock('@/lib/shared/s3', () => ({
  deleteProductImage: vi.fn(async () => {}),
  copyGalleryImageToProduct: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => {
  const query = vi.fn(async () => ({ rows: [], rowCount: 0 }))
  const txQuery = vi.fn(async (...a: any[]) => (query as any)(...a))
  return {
    query,
    queryOne: vi.fn(async () => null),
    queryMany: vi.fn(async () => []),
    withTransaction: vi.fn(async (fn: any) => fn({ query: txQuery })),
  }
})
vi.mock('@/lib/region/store-region-server', async importOriginal => ({
  ...(await importOriginal<object>()),
  getStoreRegion: vi.fn(),
}))

import { query } from '@/lib/shared/db'
import { createProduct } from '@admin/app/(admin)/admin/products/add/actions'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'

const GERMANY = { ...INDIA_REGION, country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const PID = '11111111-1111-4111-8111-111111111111'
const CAT = '22222222-2222-4222-8222-222222222222'

function form(fields: Record<string, string>) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.set(k, v)
  return fd
}
const insertCall = () => vi.mocked(query).mock.calls.find(c => String(c[0]).includes('INSERT INTO products'))
const col = (call: any, name: string) => {
  const cols = String(call[0])
    .match(/INSERT INTO products \(([\s\S]*?)\) VALUES/)![1]
    .split(',')
    .map(s => s.trim())
  return call[1][cols.indexOf(name)]
}
const product = {
  name: 'Bosch Drill',
  category_id: CAT,
  base_price: '100',
  mrp: '120',
  gst_percentage: '18',
  weight_grams: '500',
  package_type: 'flat_poly_m',
  product_id: PID,
  intent: 'publish',
}

describe('createProduct for a store abroad', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getStoreRegion).mockResolvedValue(GERMANY as any)
  })

  it('saves no GST rate abroad, whatever the form sends', async () => {
    await expect(createProduct(form(product))).rejects.toThrow('NEXT_REDIRECT')
    expect(col(insertCall()!, 'gst_percentage')).toBe(0)
  })

  it('keeps the rate the form sends in India', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    await expect(createProduct(form(product))).rejects.toThrow('NEXT_REDIRECT')
    expect(col(insertCall()!, 'gst_percentage')).toBe(18)
  })

  it('words a price above the list price in euros, once, with nothing about GST', async () => {
    const r = await createProduct(form({ ...product, base_price: '150', price_ex_gst: '127.12', mrp_ex_gst: '101.69', intent: 'draft' }))
    expect(r).toEqual({
      error: 'Pricing: selling price (€150.00) cannot be higher than the list price (€120.00).',
      details: ['Pricing: selling price (€150.00) cannot be higher than the list price (€120.00).'],
    })
    expect(insertCall()).toBeUndefined()
  })
})
