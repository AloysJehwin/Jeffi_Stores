import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { zonedToday } from '@jeffi/i18n'
import { asAdmin } from '../_support'

const api = vi.hoisted(() => ({ data: null as unknown, reload: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/financial',
  useSearchParams: () => new URLSearchParams('tab=cod_remittance'),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/overview/kit', async orig => ({
  ...(await orig<any>()),
  useOverviewData: () => ({ data: api.data, error: null, loading: !api.data, reload: api.reload }),
}))

import { CodRemittanceTab } from '@admin/app/(admin)/admin/financial/_components/CodRemittanceTab'

const order = (id: string, payment_status: string) => ({ id, order_number: id, customer_name: `Customer ${id}`, payment_status, total_amount: 10, delivered_at: '2026-12-10T10:00:00Z', cod_remitted_at: null })
const overview = (top: ReturnType<typeof order>[]) => {
  const totals = { collected_count: 0, collected_amount: 0, pending_count: 0, pending_amount: 0, remitted_count: 0, remitted_amount: 0 }
  const range = { from: '2026-12-01', to: '2026-12-26' }
  return { range, previous_range: range, bucket: 'day', current: totals, previous: totals, series: [], by_dim: [], top }
}
const collected = Array.from({ length: 73 }, (_, i) => order(`o${i + 1}`, 'cod_collected'))
const fetchMock = vi.fn()
const booked = () => fetchMock.mock.calls.filter(([url]) => String(url) === '/api/admin/financial/cod-remittance').map(([, init]) => JSON.parse(init.body))
const today = zonedToday('Asia/Kolkata')
/** The window that asks how and when the courier paid them over, once for all. */
const answer = (name: string) => fireEvent.click(within(screen.getByRole('dialog', { name })).getByRole('button', { name }))

describe('CodRemittanceTab', () => {
  beforeEach(() => {
    api.reload.mockReset()
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, marked: 73 }) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('pages through every order and books every collected one, not only those in sight', async () => {
    api.data = overview([order('p1', 'cod_pending'), ...collected])
    render(asAdmin(<CodRemittanceTab />))
    expect(screen.getByText('74')).toBeInTheDocument()
    expect(screen.getAllByRole('row').length).toBeLessThan(74)

    fireEvent.click(screen.getByLabelText('Select all collected'))
    fireEvent.click(screen.getByRole('button', { name: 'Mark 73 remitted' }))
    const window = screen.getByRole('dialog', { name: 'Mark 73 remitted' })
    expect(window).toHaveTextContent('73 orders · ₹730.00')
    expect(within(window).getByRole('combobox')).toHaveTextContent('Cash on delivery')
    expect(booked()).toEqual([])
    answer('Mark 73 remitted')
    await waitFor(() => expect(api.reload).toHaveBeenCalled())
    expect(booked()).toEqual([{ orderIds: collected.map(o => o.id), payment_mode: 'cod', paid_on: today }])
  })

  it('leaves out an order ticked in a period that is no longer shown', async () => {
    api.data = overview(collected.slice(0, 2))
    const { rerender } = render(asAdmin(<CodRemittanceTab />))
    fireEvent.click(screen.getByLabelText('Select all collected'))
    expect(screen.getByRole('button', { name: 'Mark 2 remitted' })).toBeInTheDocument()

    api.data = overview([collected[1], collected[2]])
    rerender(asAdmin(<CodRemittanceTab />))
    fireEvent.click(screen.getByRole('button', { name: 'Mark 1 remitted' }))
    answer('Mark 1 remitted')
    await waitFor(() => expect(api.reload).toHaveBeenCalled())
    expect(booked().map(b => b.orderIds)).toEqual([['o2']])
  })
})
