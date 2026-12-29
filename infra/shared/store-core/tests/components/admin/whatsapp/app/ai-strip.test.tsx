import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

import AiStrip from '@/components/admin/whatsapp/app/thread/AiStrip'
import type { AiInsight } from '@/lib/support/inbox-types'

const match = { productId: 'p1', variantId: null, name: 'Brass Hook', sku: null, price: 120, mrp: null, stockStatus: 'in_stock', stockQty: 3, unit: null, imageUrl: null, url: null, score: 0.9 }
const INSIGHT: AiInsight = {
  id: 'i1', sessionId: 's1', messageId: 'm1', kind: 'message', intent: 'product_enquiry', confidence: 0.9, lang: 'en', transcript: null, imageText: null, items: [], payment: null,
  reply: 'We have brass hooks at ₹120.', replyProducts: [match], entity: null, status: 'ready', error: null, createdAt: '2026-01-01T00:00:00Z',
}

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
beforeEach(() => {
  fetchMock.mockImplementation((url: string) => (url.endsWith('/ai/summary') ? json({ summary: { text: 'Asked about hooks', at: null } }) : json({ insight: { ...INSIGHT, status: 'sent' } })))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const props = { chatId: 's1', insights: [INSIGHT], summary: null, canWrite: true, onUse: vi.fn(), onQuote: vi.fn(), onInsight: vi.fn(), onSummary: vi.fn() }

describe('AiStrip', () => {
  it('Use fills the composer without sending anything', () => {
    const onUse = vi.fn()
    render(<AiStrip {...props} onUse={onUse} />)
    fireEvent.click(screen.getByText('Use'))
    expect(onUse).toHaveBeenCalledWith('We have brass hooks at ₹120.')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('Send posts the insight reply', async () => {
    const onInsight = vi.fn()
    render(<AiStrip {...props} onInsight={onInsight} />)
    fireEvent.click(screen.getByText('Send'))
    await waitFor(() => expect(onInsight).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/whatsapp/chats/s1/ai/insights/i1')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ action: 'send', text: 'We have brass hooks at ₹120.' })
  })

  it('a product chip sends it as a product, Draft quote opens the draft, Summarize shows the summary', async () => {
    const onQuote = vi.fn()
    render(<AiStrip {...props} onQuote={onQuote} />)
    fireEvent.click(screen.getByTitle('Send as a product card'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ kind: 'product', productId: 'p1', variantId: null })
    fireEvent.click(screen.getByText('Draft quote'))
    expect(onQuote).toHaveBeenCalledWith('m1')
    fireEvent.click(screen.getByText('Summarize'))
    await waitFor(() => expect(props.onSummary).toHaveBeenCalledWith({ text: 'Asked about hooks', at: null }))
  })

  it('shows reading… while pending and a payment match with Attach', async () => {
    const { rerender } = render(<AiStrip {...props} insights={[{ ...INSIGHT, status: 'pending' }]} />)
    expect(screen.getByText('Reading…')).toBeTruthy()
    rerender(<AiStrip {...props} canFinancial insights={[{ ...INSIGHT, payment: { utr: '1234', amount: 500, payer: null, paidAt: null, app: null, intent: { id: 'x', orderId: 'o1', orderNumber: '1001', amount: 500, status: 'open' } } }]} />)
    expect(screen.getByText(/UTR 1234/).textContent).toContain('order #1001')
    fireEvent.click(screen.getByText('Attach for approval'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/ai/payment'))).toBe(true))
  })
})
