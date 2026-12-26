// The order page's payment card: who gets Approve and Reject follows the scope the server names.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { asMember } from '../_support'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), usePathname: () => '/admin/orders/o1', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }), useToastOptional: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true }))

import PaymentConfirmationCard from '@admin/app/(admin)/admin/orders/[id]/_components/PaymentConfirmationCard'

const proof = {
  id: 'p1', order_id: 'o1', order_number: 'ORD-55', status: 'pending', utr: '7XY12345AB678901C', amount: '87.40', paid_on: '2026-12-24',
  total_amount: '87.40', customer_name: 'Lena Vogel', customer_email: 'lena@x.test', files: [], ocr_status: 'done', ocr_fields: null, checks: null,
  reject_reason: null, created_at: '2026-12-24T10:00:00Z', utr_also_on: null,
  method: { id: 'm1', type: 'paypal', name: 'PayPal', payee: { account: 'pay@brezel.test' }, link: '', qrUrl: '', instructions: '', requireReference: true, requireScreenshot: false },
}
const fetchMock = vi.fn()
const answer = (decideScope: string) =>
  fetchMock.mockImplementation(async (url: string) => ({ ok: true, json: async () => (String(url).includes('/decide') ? { success: true } : { items: [proof], total: 1, bank: null, decideScope }) }))
const card = (scopes: string[]) => render(asMember(<PaymentConfirmationCard upi={null} bankOrderId="o1" paymentStatus="pending" manual />, scopes))

describe('PaymentConfirmationCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('lets order staff approve where the server says orders:write decides', async () => {
    answer('orders:write')
    card(['orders:write'])
    expect(await screen.findByText('7XY12345AB678901C')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls.find(([u]) => String(u).includes('/decide'))!
    expect(url).toBe('/api/admin/payments/bank-transfer/p1/decide')
    expect(JSON.parse(init.body)).toEqual({ action: 'approve' })
  })

  it('shows the payment, with the buttons off, to a member who may not decide', async () => {
    answer('financial:write')
    card(['orders:write'])
    expect(await screen.findByText('7XY12345AB678901C')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled()
  })

  describe('with no proof yet', () => {
    const waiting = 'Waiting for the customer to send proof of the transfer.'
    const bank = (paymentStatus: string, orderStatus: string) =>
      render(asMember(<PaymentConfirmationCard upi={null} bankOrderId="o1" paymentStatus={paymentStatus} orderStatus={orderStatus} />, ['orders:write']))
    beforeEach(() => fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ items: [], total: 0, bank: null, decideScope: 'orders:write' }) })))

    it('waits for one while the order is open and unpaid', async () => {
      bank('unpaid', 'pending')
      expect(await screen.findByText(waiting)).toBeInTheDocument()
    })

    it('says nothing once the order is refunded or cancelled', async () => {
      for (const [paymentStatus, orderStatus] of [['refunded', 'cancelled'], ['unpaid', 'cancelled'], ['refunded', 'delivered']]) {
        fetchMock.mockClear()
        const { unmount } = bank(paymentStatus, orderStatus)
        await waitFor(() => expect(fetchMock).toHaveBeenCalled())
        await act(async () => {
          await new Promise(r => setTimeout(r, 0))
        })
        expect(screen.queryByText(waiting)).toBeNull()
        expect(screen.queryByText('Bank transfer')).toBeNull()
        unmount()
      }
    })
  })
})
