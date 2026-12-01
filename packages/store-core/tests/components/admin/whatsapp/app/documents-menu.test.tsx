import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

import DocumentsMenu from '@/components/admin/whatsapp/app/thread/DocumentsMenu'

const CTX = {
  orders: [
    { id: 'o1', number: '1001', status: 'pending', paymentStatus: null, total: 1500, due: 500, placedAt: '2026-01-02', items: 'Brass hook x4', invoiceNumber: 'INV-9' },
    { id: 'o2', number: '1002', status: 'delivered', paymentStatus: 'paid', total: 300, due: 0, placedAt: '2026-01-03', items: null, invoiceNumber: null },
  ],
  quotations: [{ id: 'q1', number: 'QT-1', status: 'sent', total: 900, date: '2026-01-01', customerResponse: null, convertedOrderId: null, viewUrl: null }],
  capabilities: { paymentLink: true, upiQr: true, documentTemplates: true },
}

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
const posts = () => fetchMock.mock.calls.filter(([, i]) => i?.method === 'POST').map(([u, i]) => [u, JSON.parse(i.body)])
beforeEach(() => {
  fetchMock.mockImplementation((url: string, init?: RequestInit) => (init?.method === 'POST' ? json({ message: { id: 'm1' } }) : json(CTX)))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('DocumentsMenu', () => {
  it('sends each kind with its body', async () => {
    render(<DocumentsMenu chatId="s1" windowOpen onClose={vi.fn()} />)
    fireEvent.click(await screen.findByLabelText('Send Quotation QT-1'))
    fireEvent.click(screen.getByLabelText('Send Invoice INV-9'))
    fireEvent.click(screen.getByLabelText('Send Order confirmation #1002'))
    fireEvent.click(screen.getByLabelText('Send Payment link #1001'))
    fireEvent.click(screen.getByLabelText('Send UPI QR #1001'))
    fireEvent.click(screen.getByLabelText('Send Order status #1001'))
    await waitFor(() => expect(posts()).toHaveLength(6))
    const url = '/api/admin/whatsapp/chats/s1/send'
    expect(posts()).toEqual([
      [url, { kind: 'document', doc: 'quotation', id: 'q1' }],
      [url, { kind: 'document', doc: 'invoice', id: 'o1' }],
      [url, { kind: 'document', doc: 'order', id: 'o2' }],
      [url, { kind: 'payment_link', orderId: 'o1' }],
      [url, { kind: 'upi_qr', orderId: 'o1' }],
      [url, { kind: 'order_status', orderId: 'o1' }],
    ])
    expect(screen.queryByLabelText('Send Payment link #1002')).toBeNull()
  })

  it('says so when the 24 h window is closed (409)', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => (init?.method === 'POST' ? json({ error: 'closed', code: 'window_closed' }, 409) : json(CTX)))
    render(<DocumentsMenu chatId="s1" windowOpen={false} onClose={vi.fn()} />)
    expect(await screen.findByText(/documents go out as approved templates/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Send Quotation QT-1'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/24-hour window is closed/)
  })
})
