import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin } from '../_support'

const push = vi.fn()
let sp = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/invoices',
  useSearchParams: () => sp,
}))
vi.mock('@/contexts/ToastContext', async orig => ({ ...(await orig<object>()), useToast: () => ({ showToast: vi.fn() }), useToastOptional: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', async orig => ({ ...(await orig<object>()), useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('@/components/ui/HoverCard', () => ({ default: ({ trigger }: any) => <>{trigger}</> }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import InvoicesTable from '@admin/app/(admin)/admin/invoices/_components/InvoicesTable'
import InvoicesMobileList from '@admin/app/(admin)/admin/invoices/_components/InvoicesMobileList'
import type { Invoice } from '@admin/app/(admin)/admin/invoices/InvoicesClient'
import { ListColumnsProvider, useShownColumnKeys } from '@/components/admin/kit/own-columns'
import { INVOICES_ENTITY } from '@jeffi/list-filters'

const inv = (over: Record<string, unknown> = {}) =>
  ({
    id: 'i1', order_number: 'ORD-1', invoice_number: 'INV-100', invoice_date: '2026-02-01', customer_name: 'Asha Rao', customer_phone: '9999999999',
    customer_email: 'asha@x.test', total_amount: '1180', taxable_amount: '1000', cgst_amount: '90', sgst_amount: '90', igst_amount: '0', payment_status: 'paid',
    status: 'confirmed', source: 'offline', buyer_gstin: '29AAAAA0000A1Z5', irn: null, irn_status: null, eway_bill_no: null, pdf_url: null, ...over,
  }) as unknown as Invoice
const listOf = (rows: Invoice[]) => ({ rows, loading: false, hasMore: false, loadingMore: false, total: rows.length, loadMore: vi.fn(), retry: vi.fn(), reload: vi.fn(), setRows: vi.fn() })
const onOpen = vi.fn()
const table = (rows: Invoice[]) => (
  <InvoicesTable
    list={listOf(rows)}
    canWrite
    cur={v => `₹${v}`}
    date={s => s}
    sourceText={s => s}
    sendingEmailId={null}
    cancellingId={null}
    onOpen={onOpen}
    onSendEmail={vi.fn()}
    onCancel={vi.fn()}
    onEdit={vi.fn()}
  />
)
const realMedia = window.matchMedia
const media = (wide: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('min-width') ? wide : q.includes('max-width') ? !wide : false, media: q, addEventListener() {}, removeEventListener() {} })) as any
}
const heads = () => screen.getAllByRole('columnheader').map(h => h.textContent)
// The person's own columns, as the admin layout hands them over.
const chosen = (columns: string[], ui: ReactNode) => <ListColumnsProvider initial={{ choices: { invoices: columns }, meta: { invoices: [] } }}>{ui}</ListColumnsProvider>

describe('InvoicesTable', () => {
  beforeEach(() => {
    sp = new URLSearchParams()
    region = undefined
    push.mockClear()
    onOpen.mockClear()
    media(true)
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) })))
  })
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('keeps the columns and their order on a computer, under the tour mark, each sorted by the API', () => {
    render(asAdmin(table([inv()])))
    expect(document.querySelector('[data-tour="invoices.table"] table')).toBeTruthy()
    expect(heads()).toEqual(['Invoice No', 'Customer', 'Date', 'Amount', 'Payment', 'Source', 'IRN', 'Actions'])
    const sorts: [string, string][] = [['Invoice No', 'invoice_number&dir=asc'], ['Customer', 'customer_name&dir=asc'], ['Date', 'invoice_date&dir=desc'], ['Amount', 'total_amount&dir=desc'], ['Payment', 'payment_status&dir=asc'], ['Source', 'source&dir=asc'], ['IRN', 'irn_status&dir=asc']]
    for (const [name, q] of sorts) {
      fireEvent.click(screen.getByRole('columnheader', { name }))
      expect(push).toHaveBeenLastCalledWith(`/admin/invoices?sort=${q}`, { scroll: false })
    }
  })

  it('has no IRN column abroad', () => {
    region = GERMANY
    render(asAdmin(table([inv()])))
    expect(heads()).toEqual(['Invoice No', 'Customer', 'Date', 'Amount', 'Payment', 'Source', 'Actions'])
  })

  it('a click in the number cell stays with its link; anywhere else in the row opens the invoice', () => {
    render(asAdmin(table([inv()])))
    fireEvent.click(screen.getByText('ORD-1'))
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Asha Rao'))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }))
  })

  it('on a phone lists cards under the count and the sort, not the table', () => {
    media(false)
    render(asAdmin(table([inv(), inv({ id: 'c1', invoice_number: 'CS-1', source: 'cash_sale', customer_name: 'Beta' })])))
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getAllByText((_, el) => el?.textContent === '2 invoices').length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Open invoice INV-100' })).toHaveAttribute('href', expect.stringContaining('/admin/invoices/i1/view'))
    expect(screen.getByRole('link', { name: 'Open invoice CS-1' })).toHaveAttribute('href', expect.stringContaining('/admin/cash-sale/c1/view'))
    expect(screen.getByText('Asha Rao')).toBeInTheDocument()
    expect(screen.getByText('Beta')).toBeInTheDocument()
  })

  it('shows, hides and orders the columns the person chose, on the table and on the phone card', () => {
    render(asAdmin(chosen(['total_amount', 'invoice_number', '-customer_name'], table([inv()]))))
    expect(heads()).toEqual(['Amount', 'Invoice No', 'Date', 'Payment', 'Source', 'IRN', 'Actions'])
  })

  it("builds a phone card from the chosen columns once there is a choice", () => {
    media(false)
    render(asAdmin(chosen(['-customer_name'], table([inv()]))))
    const card = document.querySelector('[data-own-card]') as HTMLElement
    expect(card).toBeTruthy()
    expect(within(card).getByText('INV-100')).toBeInTheDocument()
    expect(within(card).queryByText('Asha Rao')).not.toBeInTheDocument()
    expect(card.querySelector('[data-own-field="invoice_date"]')?.textContent).toContain('2026-02-01')
  })

  it("hands the export the shown columns under the export's own names", () => {
    const Shown = () => <output data-testid="shown">{useShownColumnKeys('invoices')?.join(',')}</output>
    render(
      asAdmin(
        chosen(
          ['-irn_status'],
          <>
            {table([inv()])}
            <Shown />
          </>
        )
      )
    )
    const keys = screen.getByTestId('shown').textContent!.split(',')
    expect(keys).toEqual(['invoice_number', 'customer', 'invoice_date', 'total', 'payment_status', 'source'])
    const exported = new Set(INVOICES_ENTITY.export?.columns.map(c => c.key))
    expect(keys.filter(k => !exported.has(k))).toEqual([])
  })
})

describe('InvoicesMobileList', () => {
  beforeEach(() => {
    region = undefined
    media(false)
  })
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('opens the actions in place of the details: one sheet at a time', async () => {
    render(asAdmin(<InvoicesMobileList invoices={[inv()]} canWrite sendingEmailId={null} cancellingId={null} onSendEmail={vi.fn()} onCancel={vi.fn()} />))
    fireEvent.click(screen.getByRole('button', { name: 'More actions: INV-100' }))
    expect(await screen.findByText('GSTIN')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
    expect(await screen.findByText('View invoice')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('GSTIN')).not.toBeInTheDocument())
    expect(screen.getByText('View invoice')).toBeInTheDocument()
  })
})
