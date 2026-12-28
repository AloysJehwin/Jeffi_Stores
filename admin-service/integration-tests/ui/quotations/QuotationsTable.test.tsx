import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin } from '../_support'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/quotations',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/contexts/ToastContext', async orig => ({ ...(await orig<object>()), useToast: () => ({ showToast: vi.fn() }), useToastOptional: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', async orig => ({ ...(await orig<object>()), useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('@/components/ui/HoverCard', () => ({ default: ({ trigger }: any) => <>{trigger}</> }))
vi.mock('@/components/admin/RowActions', () => ({
  default: ({ actions }: any) => (
    <div>
      {actions.filter((a: any) => !a.hidden).map((a: any) => (
        <button key={a.key} onClick={() => a.onSelect?.()}>{a.label}</button>
      ))}
    </div>
  ),
}))

import QuotationsTable from '@admin/app/(admin)/admin/quotations/_components/QuotationsTable'
import QuotationsMobileList from '@admin/app/(admin)/admin/quotations/_components/QuotationsMobileList'
import type { Quotation } from '@admin/app/(admin)/admin/quotations/QuotationsClient'
import { ListColumnsProvider, useShownColumnKeys } from '@/components/admin/kit/own-columns'
import { QUOTATIONS_ENTITY } from '@jeffi/list-filters'

const quote = (over: Record<string, unknown> = {}) =>
  ({
    id: 'q1', quote_number: 'QT-001', quote_date: '2026-02-01', status: 'final', consignee_name: 'Acme Pvt Ltd', consignee_phone: '9999999999',
    consignee_city: 'Pune', consignee_state: 'Maharashtra', consignee_email: 'buyer@x.test', total_amount: 1180, converted_order_id: null, from_rfq: false, ...over,
  }) as unknown as Quotation
const listOf = (rows: Quotation[]) => ({ rows, loading: false, hasMore: false, loadingMore: false, total: rows.length, loadMore: vi.fn(), retry: vi.fn(), reload: vi.fn(), setRows: vi.fn() })
const pagerOf = (total: number) => ({ page: 1, pageSize: 10, total, hasNext: total > 10, loading: false, setPage: vi.fn() })
const onOpen = vi.fn()
const onConvert = vi.fn()
const onDelete = vi.fn()
const table = (rows: Quotation[], section: 'list' | 'drafts' = 'list', total = rows.length) => (
  <QuotationsTable
    section={section}
    list={listOf(section === 'list' ? rows : [])}
    drafts={{ rows: section === 'drafts' ? rows : [], loading: false, pager: pagerOf(total) }}
    canWrite
    cur={v => `₹${v}`}
    date={d => d}
    sendingEmailId={null}
    onOpen={onOpen}
    onEdit={vi.fn()}
    onSendEmail={vi.fn()}
    onConvert={onConvert}
    onDelete={onDelete}
  />
)
const realMedia = window.matchMedia
const media = (wide: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('min-width') ? wide : q.includes('max-width') ? !wide : false, media: q, addEventListener() {}, removeEventListener() {} })) as any
}
const heads = () => screen.getAllByRole('columnheader').map(h => h.textContent)
const chosen = (columns: string[], ui: ReactNode, meta: object[] = []) => <ListColumnsProvider initial={{ choices: { quotations: columns }, meta: { quotations: meta as any } }}>{ui}</ListColumnsProvider>
const counted = (text: string) => screen.getAllByText((_, el) => el?.textContent === text).length

describe('QuotationsTable', () => {
  beforeEach(() => {
    push.mockClear()
    onOpen.mockClear()
    onConvert.mockClear()
    onDelete.mockClear()
    media(true)
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ values: {} }) })))
  })
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('keeps the columns and their order on a computer, under the tour mark, each sorted by the API', () => {
    render(asAdmin(table([quote()])))
    expect(document.querySelector('[data-tour="quotations.table"] table')).toBeTruthy()
    expect(heads()).toEqual(['Quote #', 'Date', 'Consignee', 'Total', 'Status', 'Actions'])
    const sorts: [string, string][] = [['Quote #', 'quote_number&dir=asc'], ['Date', 'quote_date&dir=desc'], ['Consignee', 'consignee_name&dir=asc'], ['Total', 'total_amount&dir=desc'], ['Status', 'status&dir=asc']]
    for (const [name, q] of sorts) {
      fireEvent.click(screen.getByRole('columnheader', { name }))
      expect(push).toHaveBeenLastCalledWith(`/admin/quotations?sort=${q}`, { scroll: false })
    }
  })

  it('keeps the actions cell in its order: the row actions, the conversion or its invoice, then delete', () => {
    render(asAdmin(table([quote(), quote({ id: 'q2', quote_number: 'QT-002', status: 'draft', consignee_email: null }), quote({ id: 'q3', quote_number: 'QT-003', converted_order_id: 'o9' })])))
    const cells = screen.getAllByRole('row').slice(1).map(r => within(r).getAllByRole('cell').at(-1)!)
    const names = (cell: HTMLElement) => within(cell).queryAllByRole('button').map(b => b.textContent)
    expect(names(cells[0])).toEqual(['View Detail', 'Download PDF', 'Send email to buyer@x.test', '→ Invoice'])
    expect(names(cells[1])).toEqual(['Edit', 'View Detail', 'Download PDF', 'Delete'])
    expect(within(cells[2]).getByRole('link', { name: 'Invoiced ↗' })).toHaveAttribute('href', expect.stringContaining('/admin/invoices/o9/view'))
    fireEvent.click(within(cells[0]).getByRole('button', { name: '→ Invoice' }))
    fireEvent.click(within(cells[1]).getByRole('button', { name: 'Delete' }))
    expect(onConvert).toHaveBeenCalledWith(expect.objectContaining({ id: 'q1' }))
    expect(onDelete).toHaveBeenCalledWith('q2')
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('a click on the number stays with its link; anywhere else in the row opens the quotation', () => {
    render(asAdmin(table([quote()])))
    fireEvent.click(screen.getByRole('link', { name: 'QT-001' }).closest('td')!)
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Acme Pvt Ltd'))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'q1' }))
  })

  it('on a phone lists cards under the count and the sort, not the table', () => {
    media(false)
    render(asAdmin(table([quote(), quote({ id: 'q2', quote_number: 'QT-002', consignee_name: 'Beta Co' })])))
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(counted('2 quotations')).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Open quotation QT-001' })).toHaveAttribute('href', expect.stringContaining('/admin/quotations/q1/view'))
    expect(screen.getByText('Beta Co')).toBeInTheDocument()
  })

  it('Drafts: counts every draft, not only the page, and has its own empty state', () => {
    media(false)
    const { unmount } = render(asAdmin(table([quote({ status: 'draft' })], 'drafts', 37)))
    expect(counted('37 drafts')).toBeGreaterThan(0)
    unmount()
    render(asAdmin(table([], 'drafts', 0)))
    expect(screen.getByText('No draft quotations.')).toBeInTheDocument()
  })

  it('shows, hides and orders the columns the person chose', () => {
    render(asAdmin(chosen(['total_amount', 'quote_number', '-consignee_name'], table([quote()]))))
    expect(heads()).toEqual(['Total', 'Quote #', 'Date', 'Status', 'Actions'])
  })

  it('adds an extra column the person chose and reads its values for the rows on screen', async () => {
    render(asAdmin(chosen(['+tax'], table([quote()]), [{ key: 'tax', label: 'tax', format: 'money', sortable: true }])))
    expect(heads()).toEqual(['Quote #', 'Date', 'Consignee', 'Total', 'Status', 'Tax', 'Actions'])
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(c => String(c[0]).includes('/api/admin/list-columns/values'))).toBe(true))
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).includes('/api/admin/list-columns/values'))!
    expect(JSON.parse(String((call[1] as RequestInit).body))).toMatchObject({ list: 'quotations', keys: ['tax'], ids: ['q1'] })
  })

  it('builds a phone card from the chosen columns once there is a choice', () => {
    media(false)
    render(asAdmin(chosen(['-consignee_name'], table([quote()]))))
    const card = document.querySelector('[data-own-card]') as HTMLElement
    expect(card).toBeTruthy()
    expect(within(card).getByText('QT-001')).toBeInTheDocument()
    expect(within(card).queryByText('Acme Pvt Ltd')).not.toBeInTheDocument()
    expect(card.querySelector('[data-own-field="quote_date"]')?.textContent).toContain('2026-02-01')
  })

  it("hands the export the shown columns under the export's own names", () => {
    const Shown = () => <output data-testid="shown">{useShownColumnKeys('quotations')?.join(',')}</output>
    render(
      asAdmin(
        chosen(
          ['-status'],
          <>
            {table([quote()])}
            <Shown />
          </>
        )
      )
    )
    const keys = screen.getByTestId('shown').textContent!.split(',')
    expect(keys).toEqual(['quote_number', 'quote_date', 'consignee', 'total'])
    const exported = new Set(QUOTATIONS_ENTITY.export?.columns.map(c => c.key))
    expect(keys.filter(k => !exported.has(k))).toEqual([])
  })
})

describe('QuotationsMobileList', () => {
  beforeEach(() => media(false))
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('opens the actions in place of the details: one sheet at a time', async () => {
    render(asAdmin(<QuotationsMobileList quotations={[quote()]} canWrite sendingEmailId={null} onSendEmail={vi.fn()} onDelete={vi.fn()} onConvert={vi.fn()} />))
    fireEvent.click(screen.getByRole('button', { name: 'More actions: QT-001' }))
    expect(await screen.findByText('Consignee')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
    expect(await screen.findByText('Convert to invoice')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Consignee')).not.toBeInTheDocument())
    expect(screen.getByText('Convert to invoice')).toBeInTheDocument()
  })
})
