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
const DOCS = {
  receipt: [{ id: 'o2', label: 'Receipt #1002', sub: '₹300 · delivered' }],
  packing_slip: [{ id: 'o1', label: 'Packing slip #1001', sub: null }],
  einvoice: [{ id: 'o1', label: 'E-invoice INV-9', sub: null }],
  ewaybill: [{ id: 'o1', label: 'E-way bill 1234', sub: 'Order #1001' }],
  purchase_order: [{ id: 'po1', label: 'Purchase order PO-7', sub: '₹1,200 · sent' }],
  supplier: 'Metro Traders',
}
beforeEach(() => {
  fetchMock.mockImplementation((url: string, init?: RequestInit) => (init?.method === 'POST' ? json({ message: { id: 'm1' } }) : json(String(url).endsWith('/documents') ? DOCS : CTX)))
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

  it('lists receipts, packing slips, e-invoices, e-way bills and a supplier’s purchase orders, and sends each through the documents route', async () => {
    render(<DocumentsMenu chatId="s1" windowOpen onClose={vi.fn()} />)
    expect(await screen.findByText('To Metro Traders')).toBeTruthy()
    for (const l of ['Receipt #1002', 'Packing slip #1001', 'E-invoice INV-9', 'E-way bill 1234', 'Purchase order PO-7']) fireEvent.click(await screen.findByLabelText(`Send ${l}`))
    await waitFor(() => expect(posts()).toHaveLength(5))
    const url = '/api/admin/whatsapp/chats/s1/documents'
    expect(posts()).toEqual([
      [url, { doc: 'receipt', id: 'o2' }],
      [url, { doc: 'packing_slip', id: 'o1' }],
      [url, { doc: 'einvoice', id: 'o1' }],
      [url, { doc: 'ewaybill', id: 'o1' }],
      [url, { doc: 'purchase_order', id: 'po1' }],
    ])
  })

  it('a closed window (409) on one of the new documents shows the same note', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => (init?.method === 'POST' ? json({ error: 'closed', code: 'window_closed' }, 409) : json(String(url).endsWith('/documents') ? DOCS : CTX)))
    render(<DocumentsMenu chatId="s1" windowOpen={false} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByLabelText('Send Receipt #1002'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/24-hour window is closed/)
  })

  it('a chat with no extra documents shows none of those sections', async () => {
    fetchMock.mockImplementation((url: string) => json(String(url).endsWith('/documents') ? { receipt: [], packing_slip: [], einvoice: [], ewaybill: [], purchase_order: [], supplier: null } : CTX))
    render(<DocumentsMenu chatId="s1" windowOpen onClose={vi.fn()} />)
    await screen.findByLabelText('Send Quotation QT-1')
    for (const t of ['Receipts', 'Packing slips', 'E-invoices', 'E-way bills', 'Purchase orders']) expect(screen.queryByText(t)).toBeNull()
  })
})
