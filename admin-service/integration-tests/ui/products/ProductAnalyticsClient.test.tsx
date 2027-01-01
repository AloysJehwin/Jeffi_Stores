import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => '/admin/products/p1/analytics', useSearchParams: () => new URLSearchParams() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@admin/app/(admin)/admin/products/[id]/analytics/_components/TrafficCard', () => ({
  TrafficCard: ({ series }: any) => <div>traffic-card:{series.length}</div>,
}))
vi.mock('@/components/admin/product-form/PriceHistoryPanel', () => ({ default: ({ productId }: any) => <div>price-history:{productId}</div> }))
vi.mock('@/components/ui/CopySku', () => ({ default: () => <span>copy</span> }))

import ProductAnalyticsClient from '@admin/app/(admin)/admin/products/[id]/analytics/ProductAnalyticsClient'
import { ANALYTICS } from './product-analytics-data'
import { TabActionsHost, Tabs } from '@/components/admin/kit/core'

const base = ANALYTICS
const price = base.price!

const fetchMock = vi.fn()

describe('ProductAnalyticsClient', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('renders toolbar, KPIs and the preview cards from the initial data', () => {
    render(<ProductAnalyticsClient productId="p1" initial={base} />)
    expect(screen.getByText(/SKU: W-1/)).toBeInTheDocument()
    expect(screen.getByText('Brand: Acme')).toBeInTheDocument()
    expect(screen.getAllByText('Views')).toHaveLength(2)
    expect(screen.getAllByText('1,200')[0]).toBeInTheDocument()
    expect(screen.getByText('3 active now')).toBeInTheDocument()
    expect(screen.getByText('₹18,000')).toBeInTheDocument()
    expect(screen.getByText('traffic-card:1')).toBeInTheDocument()
    expect(screen.getByText('google.com')).toBeInTheDocument()
    expect(screen.getByText('No variant')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '30d' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('has the day range and Export on the tab line', () => {
    const { container } = render(
      <TabActionsHost>
        <Tabs tabs={[{ id: 'analytics', label: 'Analytics' }]} value="analytics" onChange={() => {}} />
        <ProductAnalyticsClient productId="p1" initial={base} />
      </TabActionsHost>
    )
    const line = within(container.querySelector<HTMLElement>('[data-tab-tools]')!)
    expect(line.getByRole('button', { name: '90d' })).toBeInTheDocument()
    expect(line.queryByText(/SKU: W-1/)).toBeNull()
  })

  it('previews the latest buyers, with a link to the full list in a dialog', () => {
    render(<ProductAnalyticsClient productId="p1" initial={base} />)
    expect(screen.getAllByRole('link', { name: /Buyer \d/ })).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: 'View all (7) →' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getAllByRole('link', { name: /Buyer \d/ })).toHaveLength(7)
    expect(within(dialog).getByText('7 orders · last 30 days')).toBeInTheDocument()
  })

  it('puts the cards beside the traffic so that both columns are about as high', () => {
    const buyers = Array.from({ length: 12 }, (_, i) => ({ ...base.recentBuyers[0], customerName: `Buyer ${i + 1}`, orderNumber: `N-${i + 1}` }))
    const column = (text: string | RegExp) => screen.getByText(text).closest('[class*="last-child"]')
    const shown = () => screen.getAllByText(/^Buyer \d+$/).length
    const series = (days: number) =>
      Array.from({ length: days }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 5 + i)).toISOString().slice(0, 10), views: 3, carts: 0, orders: 0 }))
    const at = (days: number, timeSeries = series(days)) =>
      render(<ProductAnalyticsClient productId="p1" initial={{ ...base, days, timeSeries, recentBuyers: buyers }} />)
    // [days, buyers on the card, referrers below the traffic]
    for (const [days, buyersShown, below] of [[7, 5, true], [14, 5, false], [30, 3, true], [60, 5, true], [90, 5, false], [365, 5, false]] as const) {
      const { unmount } = at(days)
      expect([days, shown()]).toEqual([days, buyersShown])
      expect(column('Top Referrers')).toBe(below ? column(/^traffic-card/) : column('Recent Buyers'))
      unmount()
    }
    // Ninety days with two visits only: a short list all the same.
    at(90, series(90).map((r, i) => (i === 3 || i === 50 ? r : { ...r, views: 0 })))
    expect(shown()).toBe(3)
    expect(column('Top Referrers')).toBe(column(/^traffic-card/))
  })

  it('has no breakdown for a product without options', () => {
    const items = [{ key: 'product', name: 'Widget' }]
    const only = { ...base.variantBreakdown[1], key: 'product' }
    render(<ProductAnalyticsClient productId="p1" initial={{ ...base, price: { ...price, items, item: 'product' }, variantBreakdown: [only] }} />)
    expect(screen.queryByText('Variant Breakdown')).toBeNull()
    expect(screen.getByText('Recent Buyers')).toBeInTheDocument()
  })

  it('shows empty-state copy when a card has no rows', () => {
    render(<ProductAnalyticsClient productId="p1" initial={{ ...base, referrers: [], recentBuyers: [], variantBreakdown: [] }} />)
    expect(screen.getByText('No referrer data yet.')).toBeInTheDocument()
    expect(screen.getByText('No paid orders in this range.')).toBeInTheDocument()
    expect(screen.getByText('No buyers yet.')).toBeInTheDocument()
  })

  it('changing the range refetches and renders the new data', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ...base, days: 7, referrers: [{ referrer: 'bing.com', sessions: 9 }] }) })
    render(<ProductAnalyticsClient productId="p1" initial={base} />)
    fireEvent.click(screen.getByRole('button', { name: '7d' }))
    expect(screen.getByRole('button', { name: '7d' })).toBeDisabled()
    await waitFor(() => expect(screen.getByText('bing.com')).toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/products/p1/analytics?days=7', { credentials: 'include' })
    expect(screen.getByRole('button', { name: '7d' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps the old data when the refetch fails', async () => {
    fetchMock.mockResolvedValue({ ok: false })
    render(<ProductAnalyticsClient productId="p1" initial={base} />)
    fireEvent.click(screen.getByRole('button', { name: '90d' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '90d' })).not.toBeDisabled())
    expect(screen.getByText('google.com')).toBeInTheDocument()
  })

  it('shows each group of figures against the period before', () => {
    render(<ProductAnalyticsClient productId="p1" initial={base} />)
    for (const title of ['Sales', 'Profit', 'Price', 'Stock', 'After the sale', 'Visits and buyers']) expect(screen.getAllByText(title).length).toBeGreaterThan(0)
    expect(screen.getByText('5 new · 4 returning')).toBeInTheDocument()
    expect(screen.getByText('₹4,200')).toBeInTheDocument()
    expect(screen.getByText('Cost known for 12 of 14 sales')).toBeInTheDocument()
    expect(screen.getByText('₹61.50')).toBeInTheDocument()
    expect(screen.getByText('5.0% of revenue')).toBeInTheDocument()
    expect(screen.getByText('₹100 – ₹120')).toBeInTheDocument()
    expect(screen.getByText('₹90 of ₹110 a piece')).toBeInTheDocument()
    expect(screen.getByText('60 days')).toBeInTheDocument()
    expect(screen.getByText('20 sold, 40 left')).toBeInTheDocument()
    expect(screen.getByText('Without a buying price: 3')).toBeInTheDocument()
    expect(screen.getByText('2 of 20 pieces')).toBeInTheDocument()
    expect(screen.getByText('Reviews: 8 · new: 2')).toBeInTheDocument()
    expect(screen.getByText('price-history:p1')).toBeInTheDocument()
  })

  it('has no profit, buying price or stock for who may not see them', () => {
    const { container } = render(
      <ProductAnalyticsClient
        productId="p1"
        initial={{ ...base, profit: null, stock: null, price: { ...price, margin: null, effects: price.effects.map(e => ({ ...e, before: e.before && { ...e.before, profit: null }, after: e.after && { ...e.after, profit: null } })) }, variantBreakdown: base.variantBreakdown.map(v => ({ ...v, profit: null })) }}
      />
    )
    expect(screen.queryByText('Profit')).toBeNull()
    expect(screen.queryByText('Profit a day')).toBeNull()
    expect(screen.queryByText('Margin over time')).toBeNull()
    expect(screen.queryByText('Stock value at cost')).toBeNull()
    expect(container.textContent).not.toMatch(/buying price/i)
    expect(screen.getByText('Price and sales')).toBeInTheDocument()
  })

  it('follows another option when it is picked, and keeps it over a change of the range', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ...base, price: { ...price, item: 'v2' } }) })
    render(<ProductAnalyticsClient productId="p1" initial={base} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Item' }))
    fireEvent.click(screen.getByRole('option', { name: 'Blue' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/products/p1/analytics?days=30&item=v2', { credentials: 'include' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '365d' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: '365d' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/products/p1/analytics?days=365&item=v2', { credentials: 'include' }))
  })

  it('has no picker for a product without options', () => {
    render(<ProductAnalyticsClient productId="p1" initial={{ ...base, price: { ...price, items: [price.items[0]] } }} />)
    expect(screen.queryByRole('combobox', { name: 'Item' })).toBeNull()
  })

  it('shows a product nobody bought yet', () => {
    const none = { ...base.totals, views: 0, uniqueViewers: 0, cartAdds: 0, orders: 0, revenue: 0, quantitySold: 0, avgPrice: null, conversionRate: 0, cartConversionRate: 0, revenuePerView: 0, activeCarts: 0 }
    const sums = { profit: null, margin: null, costPerPiece: null, discount: 0, discountShare: null, lines: 0, costedLines: 0 }
    const figures = { now: 100, before: 100, last: null, since: null, changes: 0, changesBefore: 0, low: 100, high: 100, got: null, shown: null, gotBefore: null }
    render(
      <ProductAnalyticsClient
        productId="p1"
        initial={{
          ...base,
          totals: none,
          before: none,
          profit: { now: sums, before: sums },
          price: { ...price, figures, bars: [], marks: [], effects: [], line: [{ day: base.period.from, value: 100 }], margin: { selling: [{ day: base.period.from, value: 100 }], buying: [] } },
          stock: { onHand: 0, daysLeft: null, sellThrough: null, value: null, uncosted: 0 },
          after: { ...base.after, sold: 0, returned: 0, rating: null, reviews: 0, newReviews: 0 },
        }}
      />
    )
    expect(screen.getByText('No change recorded')).toBeInTheDocument()
    expect(screen.getByText('The price has not changed in the last 12 months.')).toBeInTheDocument()
    expect(screen.getByText('No reviews yet')).toBeInTheDocument()
    expect(screen.getAllByText('No buying price recorded yet')).toHaveLength(2)
    expect(screen.getAllByText('Nothing sold in this period')).toHaveLength(2)
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|undefined|null/)
  })
})
