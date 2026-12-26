import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/invoices',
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

import InvoicesOverview from '@admin/app/(admin)/admin/invoices/_components/InvoicesOverview'

const fetchMock = vi.fn()

describe('InvoicesOverview insights', () => {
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

  it('opens the invoices issued pop-over from the period bar and loads its series', async () => {
    render(asAdmin(<InvoicesOverview />))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Insights' }))
    expect(screen.getByRole('dialog', { name: 'Invoices issued' })).toBeInTheDocument()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/admin/invoices/insights?weeks=26')
  })

  it('names what a store abroad charged by its own tax and rate, and an Indian one by the GST rate', () => {
    const none = { invoices: 0, voided: 0, value: 0, taxable: 0, gst: 0, paidValue: 0, paid: 0, unpaidValue: 0, unpaid: 0, refundedValue: 0, b2b: 0, b2bIrn: 0, customers: 0, avgInvoice: null, eInvoiceCoverage: null }
    const overview = (byRate: object[]) => ({
      period: { from: '2026-12-01', to: '2026-12-26' }, bucket: 'day', kpis: { current: { ...none, invoices: 3, gst: 46.5, taxable: 260 }, previous: none },
      outstanding: { total: 0, count: 0, overdue: 0, aging: [] }, oldestUnpaid: [], byRate, bySource: [], topCustomers: [], series: [], attention: [], filtered: false,
    })
    page.region = GERMANY
    page.data = overview([{ name: 'VAT', rate: 7, lines: 1, taxable: 110, gst: 7.7 }, { name: 'VAT', rate: 19, lines: 2, taxable: 150, gst: 28.5 }])
    const { unmount } = render(asAdmin(<InvoicesOverview />))
    expect(screen.getByText('Tax collected')).toBeInTheDocument()
    expect(screen.getByText('By tax rate')).toBeInTheDocument()
    expect(screen.getAllByText(/^VAT /).map(e => e.textContent)).toEqual(['VAT 7%', 'VAT 19%'])
    unmount()

    page.region = null
    page.data = overview([{ name: null, rate: 18, lines: 1, taxable: 100, gst: 18 }])
    render(asAdmin(<InvoicesOverview />))
    expect(screen.getByText('18%')).toBeInTheDocument()
    expect(screen.queryByText('By tax rate')).not.toBeInTheDocument()
  })
})
