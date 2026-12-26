import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin } from '../_support'

const api = vi.hoisted(() => ({ data: null as unknown, reload: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/financial',
  useSearchParams: () => new URLSearchParams('tab=receivables'),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/overview/kit', async orig => ({
  ...(await orig<any>()),
  useOverviewData: () => ({ data: api.data, error: null, loading: !api.data, reload: api.reload }),
}))

import { ReceivablesTab } from '@admin/app/(admin)/admin/financial/_components/ReceivablesTab'

const invoice = (n: number, days: number, amount: number) => ({
  order_id: `o${n}`,
  order_number: `ORD-${n}`,
  invoice_number: null,
  customer_name: `Customer ${n}`,
  user_id: null,
  total_amount: amount,
  invoice_date: '2026-10-01',
  days_outstanding: days,
  aging_bucket: days > 60 ? 'd60_plus' : days > 30 ? 'd31_60' : 'd0_30',
  payment_status: 'unpaid',
  overdue: days > 30,
})
// Owed today, oldest first, as lib/finance/receivables gives it.
const OWED = {
  range: { from: '2026-11-26', to: '2026-12-25' },
  previous_range: { from: '2026-10-27', to: '2026-11-25' },
  bucket: 'day',
  series: [],
  current: { outstanding: 1350.74, invoice_count: 3, overdue: 99.99, avg_days: 47 },
  by_aging: [
    { key: 'd0_30', amount: 1000.5, count: 1 },
    { key: 'd31_60', amount: 250.25, count: 1 },
    { key: 'd60_plus', amount: 99.99, count: 1 },
  ],
  top_debtors: [],
  open_invoices: [invoice(1, 90, 99.99), invoice(2, 45, 250.25), invoice(3, 5, 1000.5)],
}

const fetchMock = vi.fn()
/** The rows of the unpaid invoices card. */
const rows = () => within(screen.getByRole('heading', { name: 'Unpaid invoices' }).closest('[data-card]') as HTMLElement).getAllByRole('row').slice(1)
/** Each as [invoice, days cell, amount, its button]. */
const listed = () =>
  rows().map(r => {
    const cells = within(r).getAllByRole('cell')
    return [cells[0].textContent, cells[3].textContent, cells[4].textContent, within(r).queryByRole('button')?.textContent ?? null]
  })

describe('ReceivablesTab', () => {
  beforeEach(() => {
    api.data = null
    api.reload.mockReset()
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('lists every unpaid invoice oldest first, marks the overdue ones and offers Mark paid on each', async () => {
    api.data = OWED
    render(asAdmin(<ReceivablesTab />))
    expect(listed()).toEqual([
      ['ORD-1', 'Overdue90d', '₹99.99', 'Mark paid'],
      ['ORD-2', 'Overdue45d', '₹250.25', 'Mark paid'],
      ['ORD-3', '5d', '₹1,000.50', 'Mark paid'],
    ])
    expect(screen.queryByText('Overdue invoices')).not.toBeInTheDocument()
    // The figure beside it is what the list adds up to, without a comparison with another period.
    expect(screen.getAllByText('₹1,350.74').length).toBeGreaterThan(0)
    expect(screen.getByText('3 unpaid')).toBeInTheDocument()
    expect(screen.queryByText('vs previous period')).not.toBeInTheDocument()

    fireEvent.click(within(rows()[1]).getByRole('button', { name: 'Mark paid' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('ORD-2 · Customer 2 · ₹250.25')
    const sent = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('/payment-status'))
    expect(sent()).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }))
    await waitFor(() => expect(api.reload).toHaveBeenCalled())
    expect(sent()).toEqual([['/api/admin/orders/o2/payment-status', expect.objectContaining({ method: 'PATCH' })]])
    expect(JSON.parse(sent()[0][1].body)).toEqual({ payment_status: 'paid', payment_mode: 'bank_transfer', paid_on: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) })
  })

  it('shows a debtor\'s phone once with the country code, however it was typed', () => {
    const debtor = { user_id: null, order_id: 'o9', customer_name: 'Devi Sample', customer_phone: '+91 90000 00061', outstanding: 1944.5, invoice_count: 2, oldest_days: 40 }
    api.data = { ...OWED, top_debtors: [debtor] }
    render(asAdmin(<ReceivablesTab />))
    const link = screen.getByRole('link', { name: /Devi Sample/ })
    expect(link).toHaveTextContent('Devi Sample+91 9000000061')
    expect(link).toHaveAttribute('href', '/admin/orders/o9/view')
  })

  it('says so when nothing is owed', () => {
    api.data = { ...OWED, current: { outstanding: 0, invoice_count: 0, overdue: 0, avg_days: 0 }, by_aging: [], open_invoices: [] }
    render(asAdmin(<ReceivablesTab />))
    expect(screen.getByText('No unpaid invoices')).toBeInTheDocument()
    expect(screen.getByText('No unpaid customers.')).toBeInTheDocument()
  })
})
