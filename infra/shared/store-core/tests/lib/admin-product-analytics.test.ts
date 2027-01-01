import { vi, describe, it, expect, beforeEach } from 'vitest'

// The queries themselves are checked on a real database (admin-service/integration-tests/api-db/product-insights.test.ts).
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/catalog/product-insights-sales', () => ({ productSales: vi.fn(), itemKey: (v: string | null, s: string | null) => s ?? v ?? 'product' }))
vi.mock('@/lib/catalog/product-insights', async original => ({
  ...(await original<typeof import('@/lib/catalog/product-insights')>()),
  productItems: vi.fn(),
  priceLines: vi.fn(),
  productVisits: vi.fn(),
  productBuyers: vi.fn(),
  productAfterSale: vi.fn(),
  productStock: vi.fn(),
}))

import { getProductAnalyticsData } from '@/lib/shared/admin-product-analytics'
import * as db from '@/lib/shared/db'
import * as insights from '@/lib/catalog/product-insights'
import { productSales } from '@/lib/catalog/product-insights-sales'

const one = vi.mocked(db.queryOne)
const many = vi.mocked(db.queryMany)
const sales = vi.mocked(productSales)

const product = { id: 'p1', name: 'Bolt M6', sku: 'BOLT-M6', slug: 'bolt-m6', brand_name: 'Acme', inventory_quantity: null, base_price: '150.00', today: '2026-03-10', zone: 'Asia/Kolkata', currency: 'INR', suppliers: null }
const sale = (day: string, pieces: number, value: number) => ({ order: day, at: Date.parse(`${day}T06:00:00Z`), day, item: 'product', pieces, value, paid: value, counts: true, net: value, cost: pieces * 50, goods: pieces * 50 })
const visits = (views: number, cartAdds: number) => ({ views, uniqueViewers: views / 2, cartAdds })

describe('getProductAnalyticsData', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    one.mockResolvedValue(product as any)
    many.mockResolvedValue([])
    sales.mockResolvedValue([sale('2026-03-09', 4, 600), sale('2026-03-10', 1, 150), sale('2026-02-28', 2, 400)])
    vi.mocked(insights.productItems).mockResolvedValue([])
    vi.mocked(insights.priceLines).mockResolvedValue([])
    vi.mocked(insights.productVisits).mockResolvedValue({ cur: visits(40, 6), prev: visits(0, 0), activeCarts: 3 })
    vi.mocked(insights.productBuyers).mockResolvedValue({ cur: { people: 2, returning: 1 }, prev: { people: 1, returning: 0 } })
    vi.mocked(insights.productAfterSale).mockResolvedValue({ sold: 5 } as any)
    vi.mocked(insights.productStock).mockResolvedValue({ onHand: 20, value: 1000, uncosted: 0 })
  })

  it('returns null for a product that is not there, and reads nothing else', async () => {
    one.mockResolvedValue(null)
    expect(await getProductAnalyticsData('none', 30)).toBeNull()
    expect(sales).not.toHaveBeenCalled()
  })

  it('takes the last days, today included, against as many before them', async () => {
    const r = (await getProductAnalyticsData('p1', 7))!
    expect(r).toMatchObject({ days: 7, period: { from: '2026-03-04', to: '2026-03-10' }, previous: { from: '2026-02-25', to: '2026-03-03' } })
    expect(r.product).toEqual({ id: 'p1', name: 'Bolt M6', sku: 'BOLT-M6', slug: 'bolt-m6', brandName: 'Acme', stock: 0, basePrice: 150 })
    expect(r.totals).toEqual({ views: 40, uniqueViewers: 20, cartAdds: 6, orders: 2, revenue: 750, quantitySold: 5, avgPrice: 150, conversionRate: 5, cartConversionRate: 25, revenuePerView: 18.75, activeCarts: 3 })
    expect(r.before).toMatchObject({ orders: 1, revenue: 400, quantitySold: 2, avgPrice: 200, conversionRate: 0, cartConversionRate: 100, revenuePerView: 0 })
    expect(r.customers).toEqual({ people: 2, returning: 1, before: { people: 1, returning: 0 } })
  })

  it('has no profit, cost or stock unless asked for, and does not read them', async () => {
    const r = (await getProductAnalyticsData('p1', 7))!
    expect(r.profit).toBeNull()
    expect(r.stock).toBeNull()
    expect(sales.mock.calls[0][1]).toBe(false)
    expect(insights.priceLines).toHaveBeenCalledWith('p1', { cost: false, suppliers: false })
    expect(insights.productStock).not.toHaveBeenCalled()
  })

  it('has them for who may see them', async () => {
    const r = (await getProductAnalyticsData('p1', 7, { money: true, stock: true }))!
    expect(r.profit!.now).toMatchObject({ profit: 500, costPerPiece: 50 })
    expect(r.profit!.before).toMatchObject({ profit: 300 })
    expect(r.stock).toEqual({ onHand: 20, value: 1000, uncosted: 0, daysLeft: 28, sellThrough: 0.2 })
    expect(insights.priceLines).toHaveBeenCalledWith('p1', { cost: true, suppliers: true })
  })

  it('maps the days, the sources and the last buyers', async () => {
    many
      .mockResolvedValueOnce([{ date: '2026-03-10', views: '10', carts: '3', orders: '1' }])
      .mockResolvedValueOnce([{ referrer: 'google.com', sessions: '50' }])
      .mockResolvedValueOnce([{ order_number: 'ORD-1', created_at: '2026-03-10T06:00:00Z', quantity: '2', total_price: '300.00', customer_name: 'Asha' }])
    const r = (await getProductAnalyticsData('p1', 7))!
    expect(r.timeSeries).toEqual([{ date: '2026-03-10', views: 10, carts: 3, orders: 1 }])
    expect(r.referrers).toEqual([{ referrer: 'google.com', sessions: 50 }])
    expect(r.recentBuyers).toEqual([{ orderNumber: 'ORD-1', createdAt: '2026-03-10T06:00:00.000Z', quantity: 2, total: 300, customerName: 'Asha' }])
  })
})
