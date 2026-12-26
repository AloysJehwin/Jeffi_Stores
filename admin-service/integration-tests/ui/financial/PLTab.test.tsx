import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const totals = { revenue: 15000, refunds: 0, net_revenue: 15000, cogs: 10000, gross_profit: 5000, gross_margin_pct: 33.3, tax_collected: 0, order_count: 1, operating_expenses: 3000, operating_profit: 2000 }
const range = { from: '2026-04-01', to: '2026-12-26' }

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: () => {} }), usePathname: () => '/admin/financial' }))
vi.mock('@/components/admin/overview/kit', () => ({
  useOverviewData: () => ({ data: { range, previous_range: range, bucket: 'month', current: totals, previous: totals }, error: null, loading: false, reload: () => {} }),
}))
vi.mock('@/components/admin/kit/charts', () => ({ KeyedTrendCard: () => null, MixDonutCard: () => null }))
vi.mock('@/components/admin/widgets/WidgetArea', () => ({ WidgetArea: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/admin/export/ExportButton', () => ({ ExportButton: () => null }))
vi.mock('@admin/app/(admin)/admin/financial/_components/finance', () => ({ FinancePeriodBar: () => null, useFinancePeriod: () => ({ range }) }))

import { PLTab } from '@admin/app/(admin)/admin/financial/_components/PLTab'

describe('PLTab', () => {
  it('calls the operating expenses bills, not payments to suppliers', () => {
    const page = renderToStaticMarkup(<PLTab />)
    expect(page).toContain('Bills / Expenses')
    expect(page).not.toContain('PO payments')
  })
})
