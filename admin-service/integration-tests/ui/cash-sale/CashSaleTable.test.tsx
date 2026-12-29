import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin } from '../_support'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/cash-sale',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/ui/HoverCard', () => ({ default: ({ trigger }: any) => <div>{trigger}</div> }))
vi.mock('@/components/admin/RowActions', () => ({
  default: ({ actions }: any) => (
    <div>
      {actions.filter((a: any) => !a.hidden).map((a: any) => (a.href ? <a key={a.key} href={a.href}>{a.label}</a> : <button key={a.key} onClick={() => a.onSelect?.()}>{a.label}</button>))}
    </div>
  ),
}))

import CashSaleTable from '@admin/app/(admin)/admin/cash-sale/_components/CashSaleTable'
import CashSaleMobileList from '@admin/app/(admin)/admin/cash-sale/_components/CashSaleMobileList'
import type { CashSale } from '@admin/app/(admin)/admin/cash-sale/CashSaleClient'
import { ListColumnsProvider, useShownColumnKeys } from '@/components/admin/kit/own-columns'
import { useExportRowsSnapshot } from '@/components/admin/export/export-rows'
import { CASH_SALE_ENTITY } from '@/lib/filters/entities/cash-sale'

const sale = (over: Partial<CashSale> = {}): CashSale => ({
  id: 's1', order_number: 'CS-1', invoice_number: 'RC-1', invoice_date: '2026-12-01', customer_name: 'Asha', total_amount: '1180.00', taxable_amount: '1000.00',
  cgst_amount: '90', sgst_amount: '90', igst_amount: '0', payment_status: 'paid', status: 'active', notes: null, pdf_url: null, ...over,
})
const listOf = (rows: CashSale[]) => ({ rows, loading: false, hasMore: false, loadingMore: false, total: rows.length, loadMore: vi.fn(), retry: vi.fn(), reload: vi.fn(), setRows: vi.fn() })
const onOpen = vi.fn()
const onCancel = vi.fn()
const table = (rows: CashSale[], over: { filtered?: boolean; canWrite?: boolean; india?: boolean } = {}) => (
  <CashSaleTable
    list={listOf(rows)}
    filtered={over.filtered ?? false}
    canWrite={over.canWrite ?? true}
    cancellingId={null}
    india={over.india ?? true}
    money={n => `₹${n}`}
    date={s => s}
    statusWord={s => s}
    paymentColors={{ paid: 'pay-paid' }}
    onOpen={onOpen}
    onCancel={onCancel}
  />
)
const realMedia = window.matchMedia
const media = (wide: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('min-width') ? wide : q.includes('max-width') ? !wide : false, media: q, addEventListener() {}, removeEventListener() {} })) as any
}
const heads = () => screen.getAllByRole('columnheader').map(h => h.textContent)
const chosen = (columns: string[], ui: ReactNode, meta: object[] = []) => <ListColumnsProvider initial={{ choices: { cash_sale: columns }, meta: { cash_sale: meta as any } }}>{ui}</ListColumnsProvider>

describe('CashSaleTable', () => {
  beforeEach(() => {
    push.mockClear()
    onOpen.mockClear()
    onCancel.mockClear()
    media(true)
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ values: {} }) })))
  })
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('keeps the columns, their order and the Actions heading, each sorted by the API', () => {
    render(asAdmin(table([sale()])))
    expect(document.querySelector('[data-tour="cashSale.table"] table')).toBeTruthy()
    expect(heads()).toEqual(['Receipt No', 'Date', 'Customer', 'Amount', 'Payment', 'Actions'])
    expect(screen.getByRole('columnheader', { name: 'Actions' }).querySelector('.sr-only')).toBeNull()
    const sorts: [string, string][] = [['Receipt No', 'invoice_number&dir=asc'], ['Date', 'invoice_date&dir=desc'], ['Customer', 'customer_name&dir=asc'], ['Amount', 'total_amount&dir=desc'], ['Payment', 'payment_status&dir=asc']]
    for (const [name, q] of sorts) {
      fireEvent.click(screen.getByRole('columnheader', { name }))
      expect(push).toHaveBeenLastCalledWith(`/admin/cash-sale?sort=${q}`, { scroll: false })
    }
  })

  it('opens a sale from its row but not from the receipt number, and shows its cells as before', () => {
    render(asAdmin(table([sale()])))
    const link = screen.getByRole('link', { name: 'RC-1' })
    expect(link).toHaveAttribute('href', expect.stringContaining('/admin/cash-sale/s1/view'))
    expect(screen.getByText('CS-1')).toBeInTheDocument()
    expect(screen.getByText('Walk-in Customer')).toBeInTheDocument()
    expect(screen.getByText('Taxable ₹1000')).toBeInTheDocument()
    expect(screen.getByText('paid')).toHaveClass('pay-paid')
    fireEvent.click(link.closest('td')!)
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('₹1180'))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }))
  })

  it('leaves the taxable line out abroad', () => {
    render(asAdmin(table([sale()], { india: false })))
    expect(screen.queryByText(/Taxable/)).not.toBeInTheDocument()
  })

  it('keeps the receipt, the page and a cancel only for a live sale someone may change', () => {
    const { unmount } = render(asAdmin(table([sale(), sale({ id: 's2', invoice_number: 'RC-2', status: 'cancelled' })])))
    const [live, cancelled] = screen.getAllByRole('row').slice(1)
    expect(within(live).getByRole('link', { name: 'Download Receipt PDF' })).toHaveAttribute('href', '/api/admin/cash-sale/s1/receipt')
    expect(within(live).getByRole('link', { name: 'View Detail' })).toHaveAttribute('href', expect.stringContaining('/admin/cash-sale/s1/view'))
    fireEvent.click(within(live).getByRole('button', { name: 'Cancel Sale' }))
    expect(onCancel).toHaveBeenCalledWith('s1')
    expect(onOpen).not.toHaveBeenCalled()
    expect(within(cancelled).getByText('Cancelled')).toBeInTheDocument()
    expect(within(cancelled).queryByRole('button', { name: 'Cancel Sale' })).not.toBeInTheDocument()
    unmount()
    render(asAdmin(table([sale()], { canWrite: false })))
    expect(screen.queryByRole('button', { name: 'Cancel Sale' })).not.toBeInTheDocument()
  })

  it('says whether nothing exists or nothing matches the filters', () => {
    const { unmount } = render(asAdmin(table([])))
    expect(screen.getByText('No cash sales found.')).toBeInTheDocument()
    unmount()
    render(asAdmin(table([], { filtered: true })))
    expect(screen.getByText('No cash sales match these filters.')).toBeInTheDocument()
  })

  it('hands the export the sales on screen, as the page did', () => {
    const Probe = () => <output data-testid="rows">{JSON.stringify(useExportRowsSnapshot('cash_sale'))}</output>
    render(
      asAdmin(
        <>
          {table([sale(), sale({ id: 's2', invoice_number: 'RC-2' })])}
          <Probe />
        </>
      )
    )
    expect(JSON.parse(screen.getByTestId('rows').textContent!)).toEqual({ page: ['s1', 's2'] })
  })

  it('on a phone lists cards under the count and the sort, not the table', () => {
    media(false)
    render(asAdmin(table([sale(), sale({ id: 's2', invoice_number: 'RC-2' })])))
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getAllByText((_, el) => el?.textContent === '2 sales').length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Open sale RC-2' })).toBeInTheDocument()
  })

  it('shows, hides and orders the chosen columns, and reads an extra one for the rows on screen', async () => {
    render(asAdmin(chosen(['total_amount', 'invoice_number', '-customer_name', '+tax'], table([sale()]), [{ key: 'tax', label: 'tax', format: 'money', sortable: true }])))
    expect(heads()).toEqual(['Amount', 'Receipt No', 'Date', 'Payment', 'Tax', 'Actions'])
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(c => String(c[0]).includes('/api/admin/list-columns/values'))).toBe(true))
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).includes('/api/admin/list-columns/values'))!
    expect(JSON.parse(String((call[1] as RequestInit).body))).toMatchObject({ list: 'cash_sale', keys: ['tax'], ids: ['s1'] })
  })

  it('builds a phone card from the chosen columns once there is a choice', () => {
    media(false)
    render(asAdmin(chosen(['-customer_name'], table([sale()]))))
    const card = document.querySelector('[data-own-card]') as HTMLElement
    expect(card).toBeTruthy()
    expect(within(card).getByText('RC-1')).toBeInTheDocument()
    expect(within(card).queryByText('Walk-in Customer')).not.toBeInTheDocument()
    expect(card.querySelector('[data-own-field="invoice_date"]')?.textContent).toContain('2026-12-01')
  })

  it("hands the export the shown columns under the export's own names", () => {
    const Shown = () => <output data-testid="shown">{useShownColumnKeys('cash_sale')?.join(',')}</output>
    render(
      asAdmin(
        chosen(
          ['-customer_name'],
          <>
            {table([sale()])}
            <Shown />
          </>
        )
      )
    )
    const keys = screen.getByTestId('shown').textContent!.split(',')
    expect(keys).toEqual(['invoice_number', 'invoice_date', 'total', 'payment_status'])
    const exported = new Set(CASH_SALE_ENTITY.export?.columns.map(c => c.key))
    expect(keys.filter(k => !exported.has(k))).toEqual([])
  })
})

describe('CashSaleMobileList', () => {
  beforeEach(() => media(false))
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('opens the actions in place of the details: one sheet at a time', async () => {
    render(asAdmin(<CashSaleMobileList sales={[sale()]} canWrite cancellingId={null} paymentColors={{}} onCancel={vi.fn()} />))
    fireEvent.click(screen.getByRole('button', { name: 'More actions: RC-1' }))
    expect(await screen.findByText('Order')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
    expect(await screen.findByText('Download receipt PDF')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Order')).not.toBeInTheDocument())
  })
})
