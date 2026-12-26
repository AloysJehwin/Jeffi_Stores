import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

type Donut = { title: string; segments: { label: string; value: number; color: string }[]; total: string; totalLabel: string }
const api = vi.hoisted(() => ({ data: {} as Record<string, unknown>, donuts: [] as unknown[] }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: () => {} }), usePathname: () => '/admin/financial' }))
vi.mock('@/components/admin/overview/kit', () => ({ useOverviewData: (url: string) => ({ data: api.data[url.split('?')[0].split('/').pop()!], error: null, loading: false, reload: () => {} }) }))
vi.mock('@/components/admin/kit/charts', () => ({ KeyedTrendCard: () => null, MixDonutCard: (p: unknown) => (api.donuts.push(p), null) }))
vi.mock('@/components/admin/kit/card-table', () => ({
  CardTable: ({ rows, cols }: { rows: unknown[]; cols: { key: string; render: (r: unknown) => React.ReactNode }[] }) => <>{rows.map((r, i) => <p key={i}>{cols[0].render(r)}</p>)}</>,
}))
vi.mock('@/components/admin/widgets/WidgetArea', () => ({ WidgetArea: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/admin/export/ExportButton', () => ({ ExportButton: () => null }))
vi.mock('@/components/admin/insights', () => ({ PageInsights: () => null }))
vi.mock('@admin/app/(admin)/admin/financial/_components/financial-insights', () => ({ financeInsights: () => ({}) }))
vi.mock('@admin/app/(admin)/admin/financial/_components/OverviewCharts', () => ({ CashflowTrendCard: () => <p>trend</p>, OutflowDonutCard: () => null, RevenueExpenseCard: () => null, TopPayablesCard: () => null }))
vi.mock('@admin/app/(admin)/admin/financial/_components/finance', () => ({ FinancePeriodBar: () => null, AgingDonutCard: () => null, useFinancePeriod: () => ({ range: { from: '2026-12-01', to: '2026-12-26' } }) }))

import { OverviewTab } from '@admin/app/(admin)/admin/financial/_components/OverviewTab'
import { TransactionsTab } from '@admin/app/(admin)/admin/financial/_components/TransactionsTab'

const WAYS = { cash: 1000, bank_transfer: 700, online: 600, upi: 500, card: 400, cheque: 300, cod: 250, marketplace: 200, credit: 100, gift_card: 50 }
const NAMES = ['Cash', 'Bank transfer', 'Online', 'UPI', 'Card', 'Cheque', 'Cash on delivery', 'Marketplace', 'Credit', 'Gift Card']
const none = { total: 0, count: 0, aging: [] }
const totals = { revenue: 9000, orders: 3, refunds: 0, net_sales: 9000, cogs: 0, gross_profit: 9000, gross_margin: null, inflow: 4100, supplier_payments: 0, refunds_out: 0, outflow: 0, net_cash: 4100, refunds_issued: 0, refunds_issued_count: 0, gst_output: null, gst_itc: null, gst_payable: null }

describe('the ways money came in', () => {
  beforeEach(() => {
    api.donuts.length = 0
    api.data = {
      overview: {
        bucket: 'day', series: [{ label: '2026-12-02', revenue: 0, cash_in: 4100, cash_out: 0, cogs: 0 }], current: totals, previous: totals,
        by_method: Object.entries(WAYS).map(([key, amount]) => ({ key, amount, count: 1 })), by_channel: [{ key: 'website', amount: 9000, count: 3 }],
        receivables: none, payables: { ...none, due_7d: 0, due_7d_count: 0, overdue: 0, overdue_count: 0, top_suppliers: [] },
        cod: { awaiting_remittance: 0, awaiting_remittance_count: 0, in_transit: 0, in_transit_count: 0 },
        attention: { receivables: [], payables: [], cod: [], refunds: [], returns: [], adjustments: [], payouts: [], cod_stale_days: 7 },
      },
      transactions: { bucket: 'day', series: [], by_party: [], current: { inflow: 4100, outflow: 0, net: 4100, count: 9 }, previous: { inflow: 0, outflow: 0, net: 0, count: 0 }, by_method: Object.entries(WAYS).map(([method, inflow]) => ({ method, inflow, outflow: 0, count: 1 })) },
    }
  })

  it('are the same in the Overview and in Transactions, by name, sum and colour', () => {
    const page = renderToStaticMarkup(<OverviewTab />)
    // Money that came in on earlier sales is something to draw.
    expect(page).toContain('trend')
    const [ways, channels] = (api.donuts as Donut[]).slice(-2)
    expect(ways).toMatchObject({ title: 'Sales by payment method', total: '₹4,100', totalLabel: 'Inflow' })
    expect(ways.segments.map(s => s.label)).toEqual(NAMES)
    expect(new Set(ways.segments.map(s => s.color)).size).toBe(NAMES.length)
    expect(channels).toMatchObject({ title: 'Sales by channel', total: '₹9,000', totalLabel: 'Paid sales', segments: [{ label: 'Website', value: 9000 }] })

    api.donuts.length = 0
    const rows = renderToStaticMarkup(<TransactionsTab />)
    expect((api.donuts as Donut[])[0].segments).toEqual(ways.segments)
    for (const name of NAMES) expect(rows).toContain(`<p>${name}</p>`)
  })
})
