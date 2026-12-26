import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin, asMember } from '../_support'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/returns',
  useSearchParams: () => new URLSearchParams('tab=withdrawals'),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import WithdrawalsClient from '@admin/app/(admin)/admin/returns/_components/WithdrawalsClient'

const matched = {
  id: 'w-1',
  order_id: 'o-1',
  order_number: '1042',
  full_name: 'Asha Rao',
  order_reference: '#1042',
  items: 'The blue mug',
  email: 'asha@example.com',
  received_at: '2026-12-24T09:30:00.000Z',
  handled_at: null,
  handled_by_name: null,
}
const unmatched = { ...matched, id: 'w-2', order_id: null, order_number: null, full_name: 'Visit https://evil.example', order_reference: 'shop.example/x', items: null }
const json = (body: unknown) => ({ ok: true, json: async () => body })
const fetchMock = vi.fn()
const lists = () => fetchMock.mock.calls.filter(([, init]) => !init?.method)

describe('WithdrawalsClient', () => {
  beforeEach(() => {
    region = GERMANY
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (_u: string, init?: any) =>
      init?.method === 'POST' ? json({ withdrawal: { id: 'w-1' } }) : json({ withdrawals: [matched, unmatched], total: 2, hasMore: false })
    )
    vi.stubGlobal('fetch', fetchMock)
  })

  it('lists the open ones on the store’s clock, linking only the order that matched', async () => {
    render(asAdmin(<WithdrawalsClient />, ['returns:write']))
    expect(await screen.findByRole('link', { name: '#1042' })).toHaveAttribute('href', expect.stringContaining('/admin/orders/o-1/view'))
    expect(String(lists()[0][0])).toContain('status=open')
    expect(screen.getByText('The blue mug')).toBeInTheDocument()
    expect(screen.getByText('The whole order')).toBeInTheDocument()
    expect(screen.getByText(/No order matched this number and email/)).toBeInTheDocument()
    // What the shopper typed stays text.
    expect(screen.getByText('Visit https://evil.example')).toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(1)
    // 09:30 UTC is 10:30 in Berlin.
    expect(screen.getAllByText(/10:30/)).toHaveLength(2)
  })

  it('marks one handled and loads the list again', async () => {
    render(asAdmin(<WithdrawalsClient />, ['returns:write']))
    await screen.findByRole('link', { name: '#1042' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark handled' })[0])
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/returns/withdrawals/w-1/handled', expect.objectContaining({ method: 'POST' })))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Marked as handled', 'success'))
    await waitFor(() => expect(lists().length).toBeGreaterThan(1))
  })

  it('offers no action to a member who may not change returns', async () => {
    render(asMember(<WithdrawalsClient />, ['returns:read']))
    await screen.findByRole('link', { name: '#1042' })
    expect(screen.queryByRole('button', { name: 'Mark handled' })).toBeNull()
  })

  it('shows the handled ones on request', async () => {
    render(asAdmin(<WithdrawalsClient />))
    await screen.findByRole('link', { name: '#1042' })
    fireEvent.click(screen.getByRole('button', { name: 'Handled' }))
    await waitFor(() => expect(lists().some(([u]) => String(u).includes('status=handled'))).toBe(true))
  })
})
