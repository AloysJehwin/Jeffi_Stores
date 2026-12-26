import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/cash-sale',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/kit/list-filters', async orig => ({ ...(await orig<any>()), ListFilters: () => <div>filters</div> }))
const page = vi.hoisted(() => ({ data: null as any, region: null as any }))
vi.mock('@/components/admin/overview/kit', async orig => ({
  ...(await orig<any>()),
  useOverviewData: () => ({ data: page.data, error: null, loading: !page.data, reload: vi.fn() }),
}))
vi.mock('@/contexts/StoreConfigContext', async orig => {
  const real = await orig<any>()
  return { ...real, useStoreConfig: () => ({ ...real.useStoreConfig(), ...(page.region && { region: page.region }) }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'simple', fyStartMonth: 1, isIndia: false }

import CashSaleOverview from '@admin/app/(admin)/admin/cash-sale/_components/CashSaleOverview'

const fetchMock = vi.fn()

describe('CashSaleOverview insights', () => {
  beforeEach(() => {
    Object.assign(page, { data: null, region: null })
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (q: string) => ({ matches: q.includes('prefers-reduced-motion'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }),
    })
  })

  it('opens the cash sales pop-over from the period bar and loads its series', async () => {
    render(asAdmin(<CashSaleOverview />))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Insights' }))
    expect(screen.getByRole('dialog', { name: 'Cash sales' })).toBeInTheDocument()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/admin/cash-sale/insights?weeks=26')
  })

  it("has a card for the tax: GST in India, the store's own abroad once it charged some", () => {
    const none = { bills: 0, sales: 0, taxable: 0, gst: 0, cancelled: 0, cancelledValue: 0, tradingDays: 0, avgBill: null, perDay: null, cancelRate: null }
    const overview = (gst: number) => ({
      period: { from: '2026-12-01', to: '2026-12-26' }, bucket: 'day', kpis: { current: { ...none, bills: 2, gst }, previous: none },
      units: { current: { units: 0, lines: 0 }, previous: { units: 0, lines: 0 } }, today: { bills: 0, sales: 0, lastWeekBills: 0, lastWeekSales: 0 },
      byMode: [], byHour: [], topItems: [], series: [], attention: [], filtered: false,
    })
    const card = (region: object | null, gst: number, name: string) => {
      Object.assign(page, { region, data: overview(gst) })
      const { unmount } = render(asAdmin(<CashSaleOverview />))
      const found = screen.queryByText(name)
      unmount()
      return !!found
    }
    expect(card(null, 0, 'GST collected')).toBe(true)
    expect(card(GERMANY, 497.07, 'Tax collected')).toBe(true)
    expect(card(GERMANY, 0, 'Tax collected')).toBe(false)
  })
})
