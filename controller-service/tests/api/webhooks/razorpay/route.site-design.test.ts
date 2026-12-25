import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The central webhook hands a store's site design payment (Your site) to the studio's fallback, never to the order
// handlers; every other event goes on to them as before.

const m = vi.hoisted(() => ({ dispatch: vi.fn(), design: vi.fn() }))
vi.mock('@/lib/auth/audit-context', () => ({ runWithAuditActor: (_a: string, fn: () => unknown) => fn() }))
vi.mock('@/lib/payments/razorpay-events/dispatch', () => ({
  dispatchRazorpayEvent: m.dispatch,
  verifyRazorpaySignature: () => true,
  TransientWebhookError: class extends Error {},
}))
vi.mock('@/lib/payments/rzp-webhook-health', () => ({ noteRazorpayWebhook: vi.fn() }))
vi.mock('@controller/lib/billing/webhook', () => ({ onBillingSubscription: vi.fn() }))
vi.mock('@/lib/integrations/central', () => ({ centralRazorpay: async () => ({ webhook_secret: 'whsec' }) }))
vi.mock('@/lib/reliability/inbox', () => ({ bodyEventId: () => 'evt-1' }))
vi.mock('@/lib/reliability/route-inbox', () => ({ inWebhookInbox: (_m: unknown, fn: (failed: (e: unknown) => void) => unknown) => fn(() => {}) }))
vi.mock('@/lib/reliability/relay', () => ({ startOutboxRelay: vi.fn() }))
vi.mock('@controller/lib/site-studio/design-payment', () => ({ onDesignPaymentCaptured: m.design }))

import { POST } from '@controller/app/api/(public)/webhooks/razorpay/route'

const send = (event: unknown) =>
  POST(new NextRequest('http://ecom.localhost/api/webhooks/razorpay', { method: 'POST', body: JSON.stringify(event), headers: { 'x-razorpay-signature': 'sig' } }))
const captured = (notes: Record<string, string>) => ({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', notes } } } })

beforeEach(() => {
  vi.clearAllMocks()
  m.design.mockResolvedValue(true)
  m.dispatch.mockResolvedValue(undefined)
})

describe('POST /api/webhooks/razorpay (a site design)', () => {
  it('settles a design payment in the studio, not as an order', async () => {
    const res = await send(captured({ purpose: 'site_design', session_id: 'sess-1' }))
    expect(res.status).toBe(200)
    expect(m.design).toHaveBeenCalledWith({ id: 'pay_1', order_id: 'order_1', notes: { purpose: 'site_design', session_id: 'sess-1' } })
    expect(m.dispatch).not.toHaveBeenCalled()
  })

  it('leaves every other payment to the handlers', async () => {
    await send(captured({ purpose: 'wallet_topup' }))
    await send({ event: 'payment.failed', payload: { payment: { entity: { id: 'pay_2', notes: { purpose: 'site_design' } } } } })
    expect(m.design).not.toHaveBeenCalled()
    expect(m.dispatch).toHaveBeenCalledTimes(2)
  })
})
