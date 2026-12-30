import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({ queryOne: vi.fn() }))
const suggest = vi.hoisted(() => ({
  suggestBrands: vi.fn(),
  suggestBusinessRfqs: vi.fn(),
  suggestCashSales: vi.fn(),
  suggestCategories: vi.fn(),
  suggestCoupons: vi.fn(),
  suggestCustomers: vi.fn(),
  suggestEnquiries: vi.fn(),
  suggestInvoices: vi.fn(),
  suggestOrders: vi.fn(),
  suggestProducts: vi.fn(),
  suggestPurchaseOrders: vi.fn(),
  suggestQuotations: vi.fn(),
  suggestSuppliers: vi.fn(),
}))

vi.mock('@/lib/admin/suggest-queries', () => suggest)
vi.mock('@/lib/shared/db', () => ({ queryOne: mocks.queryOne }))

import { searchAdminEntities, entitySourcesFor, ENTITY_SOURCES } from '@/lib/admin/search/entities'
import { ENTITY_LIST_PAGES } from '@/lib/admin/search/recent'

const fns = Object.values(suggest)
const item = (id: string, label = `L${id}`) => ({ id, label })

beforeEach(() => {
  vi.clearAllMocks()
  for (const f of fns) f.mockResolvedValue([])
  mocks.queryOne.mockResolvedValue(null)
})

describe('searchAdminEntities', () => {
  it('returns nothing under 2 characters and calls nothing', async () => {
    expect(await searchAdminEntities(' a ', 'administrator', [])).toEqual([])
    expect(await searchAdminEntities('', 'administrator', [])).toEqual([])
    for (const f of fns) expect(f).not.toHaveBeenCalled()
    expect(mocks.queryOne).not.toHaveBeenCalled()
  })

  it('limits a scoped super_admin to its own groups', async () => {
    suggest.suggestProducts.mockResolvedValue([item('p 1', 'Bolt')])
    suggest.suggestOrders.mockResolvedValue([item('o1')])
    const groups = await searchAdminEntities('bolt', 'super_admin', ['products:read'])
    expect(groups).toHaveLength(1)
    expect(groups[0].type).toBe('products')
    expect(groups[0].label).toBe('Products')
    expect(groups[0].items[0].href).toBe('/admin/products/p%201/view')
    expect(suggest.suggestOrders).not.toHaveBeenCalled()
  })

  it('gives the administrator groups in source order, drops empties and caps at 5', async () => {
    suggest.suggestCoupons.mockResolvedValue([item('c1')])
    suggest.suggestOrders.mockResolvedValue(Array.from({ length: 8 }, (_, i) => item(`o${i}`)))
    suggest.suggestCustomers.mockResolvedValue([item('u1')])
    const groups = await searchAdminEntities('abc', 'administrator', [])
    expect(groups.map(g => g.type)).toEqual(['orders', 'customers', 'coupons'])
    expect(groups[0].items).toHaveLength(5)
    const order = ENTITY_SOURCES.map(s => s.type)
    expect(order.indexOf('orders')).toBeLessThan(order.indexOf('customers'))
  })

  it('links purchase orders to the filtered list', async () => {
    suggest.suggestPurchaseOrders.mockResolvedValue([item('9', 'PO 2026/1')])
    const groups = await searchAdminEntities('po', 'administrator', [])
    expect(groups[0].items[0].href).toBe('/admin/purchase-orders?search=PO%202026%2F1')
  })

  it('puts an exact order number first without duplicating it', async () => {
    suggest.suggestOrders.mockResolvedValue([item('o2', 'JS-1043'), item('o1', 'JS-1042')])
    mocks.queryOne.mockResolvedValue({ id: 'o1', order_number: 'JS-1042', customer_name: 'Asha' })
    const groups = await searchAdminEntities('JS-1042', 'administrator', [])
    const orders = groups.find(g => g.type === 'orders')!
    expect(orders.items.map(i => i.id)).toEqual(['o1', 'o2'])
    expect(orders.items[0]).toMatchObject({ label: 'JS-1042', sublabel: 'Asha', href: '/admin/orders/o1/view' })
  })

  it('skips the exact lookup for queries with a space or no digit', async () => {
    await searchAdminEntities('JS 1042', 'administrator', [])
    await searchAdminEntities('bolt', 'administrator', [])
    expect(mocks.queryOne).not.toHaveBeenCalled()
  })

  it('skips the exact lookup without the orders scope', async () => {
    await searchAdminEntities('JS-1042', 'super_admin', ['products:read'])
    expect(mocks.queryOne).not.toHaveBeenCalled()
  })

  it('treats a rejecting source or exact lookup as empty', async () => {
    suggest.suggestProducts.mockRejectedValue(new Error('boom'))
    suggest.suggestCustomers.mockResolvedValue([item('u1')])
    mocks.queryOne.mockRejectedValue(new Error('db'))
    const groups = await searchAdminEntities('JS-1042', 'administrator', [])
    expect(groups.map(g => g.type)).toEqual(['customers'])
  })
})

describe('entitySourcesFor', () => {
  it('filters by scope', () => {
    expect(entitySourcesFor('super_admin', []).length).toBe(0)
    expect(entitySourcesFor('super_admin', ['inventory:read']).map(s => s.type)).toEqual(['purchase_orders', 'suppliers'])
    expect(entitySourcesFor('super_admin', ['invoices:read']).map(s => s.type)).toEqual(['invoices', 'cash_sales'])
    expect(entitySourcesFor('super_admin', ['business_rfqs:read']).map(s => s.type)).toEqual(['business_rfqs'])
    expect(entitySourcesFor('administrator', []).length).toBe(ENTITY_SOURCES.length)
  })

  it('every kind has the list page its recents are kept by', () => {
    for (const s of ENTITY_SOURCES) expect(s.href({ id: 'x', label: 'x' }).startsWith(ENTITY_LIST_PAGES[s.type]?.href ?? '-'), s.type).toBe(true)
  })
})
