import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const auth = vi.hoisted(() => ({ admin: { adminId: 'a1', role: 'manager', scopes: ['invoices:read'] } as any }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(async () => auth.admin) }))
vi.mock('@/lib/queries/catalog', () => ({
  getAllCategories: vi.fn(async () => [
    { id: 'c1', name: 'Fasteners', parent_category_id: null },
    { id: 'c2', name: 'Screws', parent_category_id: 'c1' },
  ]),
  getAllBrands: vi.fn(async () => [{ id: 'b1', name: 'TVS' }]),
}))
const store = vi.hoisted(() => ({ region: null as unknown }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => store.region) }))
vi.mock('@/lib/shipping/aggregators/ship24-account', () => ({ withReturnLegs: async (r: unknown) => r }))
vi.mock('@/lib/catalog/product-attribute-filters', () => ({ getSpecFilterFields: vi.fn(async () => []) }))

import { GET } from '@admin/app/api/(admin)/admin/filters/[entity]/fields/route'
import { getAllCategories } from '@/lib/queries/catalog'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const get = (entity: string) =>
  GET(new NextRequest(`http://localhost/api/admin/filters/${entity}/fields`), { params: Promise.resolve({ entity }) })

beforeEach(() => {
  vi.clearAllMocks()
  store.region = INDIA_REGION
  auth.admin = { adminId: 'a1', role: 'manager', scopes: ['invoices:read'] }
})

describe('GET /api/admin/filters/[entity]/fields', () => {
  it('returns the product filter fields without Status, sub-categories under their parent', async () => {
    const res = await get('products')
    expect(res.status).toBe(200)
    const { fields } = await res.json()
    expect(fields.some((f: any) => f.name === 'is_active')).toBe(false)
    const category = fields.find((f: any) => f.name === 'category_id')
    expect(category.options.map((o: any) => o.label)).toEqual(['Fasteners', '— Screws'])
  })

  it('401 when signed out, 404 for another entity, 403 without a product or document scope', async () => {
    auth.admin = null
    expect((await get('products')).status).toBe(401)
    auth.admin = { adminId: 'a1', role: 'manager', scopes: ['invoices:read'] }
    expect((await get('orders')).status).toBe(404)
    auth.admin.scopes = ['customers:read']
    expect((await get('products')).status).toBe(403)
    expect(getAllCategories).not.toHaveBeenCalled()
  })

  it('leads the products of a sales channel with its own two filters, for who may read both', async () => {
    auth.admin.scopes = ['products:read']
    expect((await get('amazon.products')).status).toBe(403)
    auth.admin.scopes = ['products:read', 'amazon:read']
    const { fields } = await (await get('amazon.products')).json()
    expect(fields.slice(0, 5).map((f: any) => f.name)).toEqual(['listed', 'state', 'category_id', 'brand_id', 'is_active'])
    expect(fields[0].label).toBe('On Amazon')
    expect((await get('razorpay.products')).status).toBe(404)
    // And the other channels the viewer may see; the pickers of the documents have none.
    const others = async (entity: string) => (await (await get(entity)).json()).fields.filter((x: any) => x.section === 'Sales channels').map((x: any) => x.label)
    expect(await others('amazon.products')).toEqual([])
    auth.admin.scopes.push('ajio:read', 'merchant_sync:read')
    expect(await others('amazon.products')).toEqual(['On AJIO', 'On Google'])
    expect(await others('products')).toEqual([])
  })

  it('signs the price ranges in the store currency and leaves the GST rate out abroad', async () => {
    let { fields } = await (await get('products')).json()
    expect(fields.find((f: any) => f.label === 'Price Range').unit).toBe('₹')
    expect(fields.some((f: any) => f.label === 'GST %')).toBe(true)
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    ;({ fields } = await (await get('products')).json())
    expect(fields.find((f: any) => f.label === 'Price Range').unit).toBe('€')
    expect(fields.some((f: any) => /\bGST\b/.test(f.label))).toBe(false)
  })
})
