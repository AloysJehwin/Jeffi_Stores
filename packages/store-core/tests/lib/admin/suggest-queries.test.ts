import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
}))
const store = vi.hoisted(() => ({ region: null as unknown }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => store.region) }))

import { queryMany } from '@/lib/shared/db'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { SUGGEST_HANDLERS, SUGGEST_TYPE_SCOPES, canSuggest, suggestCoupons, suggestLineItems, suggestOrderCustomers, suggestPurchaseOrders } from '@/lib/admin/suggest-queries'

describe('suggest scope map', () => {
  it('covers exactly the handler types', () => {
    expect(Object.keys(SUGGEST_TYPE_SCOPES).sort()).toEqual(Object.keys(SUGGEST_HANDLERS).sort())
  })

  it('gives every type at least one scope', () => {
    for (const scopes of Object.values(SUGGEST_TYPE_SCOPES)) expect(scopes.length).toBeGreaterThan(0)
  })
})

describe('canSuggest', () => {
  it('allows a matching scope', () => {
    expect(canSuggest('super_admin', ['orders:read'], 'orders')).toBe(true)
  })

  it('treats write as read', () => {
    expect(canSuggest('super_admin', ['orders:write'], 'orders')).toBe(true)
  })

  it('allows any scope of a multi-scope type', () => {
    expect(canSuggest('super_admin', ['coupons:read'], 'customers')).toBe(true)
  })

  it('denies an unrelated scope', () => {
    expect(canSuggest('super_admin', ['products:read'], 'customers')).toBe(false)
    expect(canSuggest('super_admin', [], 'orders')).toBe(false)
  })

  it('denies unknown types, even for the platform administrator', () => {
    expect(canSuggest('administrator', [], 'nope')).toBe(false)
  })

  it('lets the platform administrator use every known type', () => {
    for (const t of Object.keys(SUGGEST_HANDLERS)) expect(canSuggest('administrator', [], t)).toBe(true)
  })
})

describe('suggest line items', () => {
  it('says which product is sold by its serial number, so the line asks for it', async () => {
    const row = { product_id: 'p1', variant_id: null, sub_variant_id: null, name: 'Radio', variant_name: null, sub_variant_name: null, sku: 'RAD', base_price: 1180, mrp: 1500, gst_percentage: 18, hsn_code: '8527', inventory_quantity: 3, discount_pct: 0 }
    store.region = INDIA_REGION
    vi.mocked(queryMany).mockResolvedValueOnce([{ ...row, serialized: true }, { ...row, serialized: false }] as never)
    const items = await suggestLineItems('rad')
    expect(items.map(i => i.id.split('|')[11])).toEqual(['1', ''])
  })
})

describe('suggest sublabels', () => {
  it('counts a customer\'s orders with the right plural', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([
      { email: 'a@x.in', name: 'Asha', phone: '99', n: '1' },
      { email: 'b@x.in', name: null, phone: null, n: '3' },
    ] as never)
    const items = await suggestOrderCustomers('a')
    expect(items.map(i => i.sublabel)).toEqual(['a@x.in · 99 · 1 order', 'b@x.in · 3 orders'])
  })

  it('words a coupon discount as a percentage or an amount', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([
      { id: '1', code: 'TEN', discount_type: 'percentage', discount_value: '10' },
      { id: '2', code: 'FLAT', discount_type: 'fixed', discount_value: '50' },
    ] as never)
    store.region = INDIA_REGION
    const items = await suggestCoupons('c')
    expect(items.map(i => i.sublabel)).toEqual(['10% off', '₹50 off'])
  })

  it("signs a coupon's amount in the store's currency abroad", async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([{ id: '2', code: 'FLAT', discount_type: 'fixed', discount_value: '50' }] as never)
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    expect((await suggestCoupons('c')).map(i => i.sublabel)).toEqual(['€50 off'])
  })

  it("writes a purchase order's amount with its decimals; whole rupees go without", async () => {
    const amounts = async (country: string, ...totals: string[]) => {
      store.region = country === 'IN' ? INDIA_REGION : { country, isIndia: false, ...defaultsForCountry(country) }
      vi.mocked(queryMany).mockResolvedValueOnce(totals.map(total_amount => ({ id: total_amount, po_number: 'PO-1', supplier_name: 'Muster', total_amount })) as never)
      return (await suggestPurchaseOrders('po')).map(i => i.sublabel)
    }
    expect(await amounts('DE', '940.2', '1940')).toEqual(['Muster · €940.20', 'Muster · €1,940.00'])
    expect(await amounts('IN', '940.20', '194000.00')).toEqual(['Muster · ₹940.20', 'Muster · ₹1,94,000'])
  })
})
