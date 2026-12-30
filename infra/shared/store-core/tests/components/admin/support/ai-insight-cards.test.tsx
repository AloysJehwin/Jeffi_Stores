import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import { InsightCard, AcceptedQuotations } from '@/components/admin/support/AiInsightCards'
import type { AiInsight, OpsContext } from '@/lib/support/inbox-types'

const gates = { chat: true, financial: true, quotations: true }
const match = { productId: 'p-1', variantId: null, name: 'Brass hook', sku: 'BH', price: 120, mrp: null, stockStatus: 'in_stock', stockQty: 8, unit: null, imageUrl: null, url: null, score: 0.9 }
const insight = (over: Partial<AiInsight> = {}): AiInsight => ({
  id: 'i-1', sessionId: 's-1', messageId: 'm-1', kind: 'message', intent: 'product_enquiry', confidence: 0.9, lang: 'en',
  transcript: null, imageText: null, items: [{ text: 'hooks', name: 'Brass hook', qty: 4, unit: null, specs: {}, matches: [match] }],
  payment: null, reply: 'We have brass hooks at ₹120.', replyProducts: [], entity: null, status: 'ready', error: null, createdAt: '2026-01-01T00:00:00Z', ...over,
})

const fetchMock = vi.fn()
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

describe('InsightCard', () => {
  it('renders the intent, the matched item and the suggested reply', () => {
    render(<InsightCard insight={insight()} sessionId="s-1" gates={gates} onInsight={vi.fn()} onChanged={vi.fn()} />)
    expect(screen.getByText('90% sure')).toBeTruthy()
    expect(screen.getAllByText('Brass hook').length).toBe(2) // the item and its catalog match
    expect((screen.getByLabelText('Suggested reply') as HTMLTextAreaElement).value).toBe('We have brass hooks at ₹120.')
  })

  it('posts the edited reply to the insight endpoint', async () => {
    fetchMock.mockImplementation(() => json({ insight: insight({ status: 'sent' }) }))
    const onInsight = vi.fn()
    const onChanged = vi.fn()
    render(<InsightCard insight={insight()} sessionId="s-1" gates={gates} onInsight={onInsight} onChanged={onChanged} />)
    fireEvent.change(screen.getByLabelText('Suggested reply'), { target: { value: ' Yes, in stock ' } })
    fireEvent.click(screen.getByText('Send').closest('button') as HTMLButtonElement)
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/support/sessions/s-1/ai/insights/i-1')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ action: 'send', text: 'Yes, in stock' })
    expect(toast.success).toHaveBeenCalledWith('Reply sent')
    expect(onInsight).toHaveBeenCalled()
  })

  it('explains a closed 24-hour window', async () => {
    fetchMock.mockImplementation(() => json({ code: 'window_closed' }, 409))
    render(<InsightCard insight={insight()} sessionId="s-1" gates={gates} onInsight={vi.fn()} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByText('Send').closest('button') as HTMLButtonElement)
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The 24-hour window is closed. Send a template first.'))
  })

  it('shows reading, failed and settled states', () => {
    const props = { sessionId: 's-1', gates, onInsight: vi.fn(), onChanged: vi.fn() }
    const { rerender } = render(<InsightCard insight={insight({ status: 'pending' })} {...props} />)
    expect(screen.getByText(/Reading/)).toBeTruthy()
    rerender(<InsightCard insight={insight({ status: 'failed', error: 'timeout' })} {...props} />)
    expect(screen.getByText('Could not read this message: timeout')).toBeTruthy()
    rerender(<InsightCard insight={insight({ status: 'dismissed' })} {...props} />)
    expect(screen.getByText('Dismissed.')).toBeTruthy()
  })
})

describe('AcceptedQuotations', () => {
  const ctx = { quotations: [{ id: 'q-1', number: 'QT-1', status: 'sent', total: 500, date: '2026-01-01', customerResponse: 'accepted', convertedOrderId: null, viewUrl: null }] } as unknown as OpsContext

  it('converts an accepted quotation to an order', async () => {
    fetchMock.mockImplementation(() => json({ orderId: 'o-1', orderNumber: '1001' }))
    const onChanged = vi.fn()
    render(<AcceptedQuotations sessionId="s-1" ctx={ctx} gates={gates} onChanged={onChanged} />)
    fireEvent.click(screen.getByText('Convert to order'))
    await waitFor(() => expect(screen.getByText('Send payment link')).toBeTruthy())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/support/sessions/s-1/quotations/q-1/convert')
    expect(toast.success).toHaveBeenCalledWith('Order 1001 created')
    expect(onChanged).toHaveBeenCalled()
  })

  it('renders nothing when no quotation was accepted', () => {
    const { container } = render(<AcceptedQuotations sessionId="s-1" ctx={{ quotations: [] } as unknown as OpsContext} gates={gates} onChanged={vi.fn()} />)
    expect(container.innerHTML).toBe('')
  })
})
