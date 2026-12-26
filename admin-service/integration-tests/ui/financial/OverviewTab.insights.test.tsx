import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin } from '../_support'

const api = vi.hoisted(() => ({ data: null as unknown }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/financial',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/kit/list-filters', async orig => ({ ...(await orig<any>()), ListFilters: () => <div>filters</div> }))
vi.mock('@/components/admin/overview/kit', async orig => ({
  ...(await orig<any>()),
  useOverviewData: () => ({ data: api.data, error: null, loading: !api.data, reload: vi.fn() }),
}))

import { OverviewTab } from '@admin/app/(admin)/admin/financial/_components/OverviewTab'

const fetchMock = vi.fn()

describe('OverviewTab insights', () => {
  beforeEach(() => {
    api.data = null
    region = undefined
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (q: string) => ({ matches: q.includes('prefers-reduced-motion'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }),
    })
  })

  it('opens the revenue and refunds pop-over from the period bar and loads its series', async () => {
    render(asAdmin(<OverviewTab />))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Insights' }))
    expect(screen.getByRole('dialog', { name: 'Revenue and refunds' })).toBeInTheDocument()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/admin/financial/insights?weeks=26')
  })

  it("shows Jeffi's AI charge in rupees, in a store abroad too", async () => {
    const totals = { revenue: 900, orders: 3, refunds: 0, net_sales: 900, cogs: 0, gross_profit: 900, gross_margin: null, inflow: 900, supplier_payments: 0, refunds_out: 0, outflow: 0, net_cash: 900, refunds_issued: 0, refunds_issued_count: 0, gst_output: null, gst_itc: null, gst_payable: null }
    api.data = {
      bucket: 'day', series: [], current: totals, previous: totals, by_method: [], by_channel: [],
      receivables: { total: 0, count: 0, aging: [] },
      payables: { total: 0, count: 0, due_7d: 0, due_7d_count: 0, overdue: 0, overdue_count: 0, aging: [], top_suppliers: [] },
      cod: { awaiting_remittance: 0, awaiting_remittance_count: 0, in_transit: 0, in_transit_count: 0 },
      attention: { receivables: [], payables: [], cod: [], refunds: [], returns: [], adjustments: [], payouts: [], cod_stale_days: 7 },
      ai: { amount: 1234, previous: 1000, calls: 5 },
    }
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
    render(asAdmin(<OverviewTab />))
    expect(await screen.findByText('₹1,234')).toBeInTheDocument()
    expect(screen.queryByText('€1,234')).not.toBeInTheDocument()
    expect(screen.getAllByText('€900').length).toBeGreaterThan(0)
  })
})
