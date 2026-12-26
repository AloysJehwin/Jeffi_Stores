import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/marketplace/order-guard', async orig => ({ ...(await orig<typeof import('@/lib/marketplace/order-guard')>()), marketplaceRefusalFor: vi.fn(async () => null) }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn(async () => ({ adminId: 'admin-1', role: 'super_admin', scopes: ['orders:write'] })) }))
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(),
  queryMany: vi.fn(async () => []),
  query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
  withTransaction: vi.fn(async (fn: any) => fn({ query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }) })),
  resolveRequestTenant: vi.fn().mockResolvedValue({ tenantId: 't1', slug: 'berlin' }),
}))
vi.mock('@/lib/orders/entitlements', () => ({ revokeOrderEntitlements: vi.fn().mockResolvedValue(0) }))
vi.mock('@/lib/email', () => ({ sendPaymentStatusUpdate: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/payments/razorpay', () => ({ getRazorpayForPayment: vi.fn(), isRazorpayEnabled: vi.fn().mockResolvedValue(false) }))
vi.mock('@/lib/payments/route-settlement', () => ({ applyRouteRefund: vi.fn() }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/google-ads/conversions/queue', () => ({ queueAdsConversion: vi.fn(async () => ({ action: 'none' })) }))
vi.mock('@/lib/payments/stripe/account', () => ({ stripeRefundsOn: vi.fn(async () => true) }))
vi.mock('@/lib/payments/refund', async orig => ({
  ...(await orig<typeof import('@/lib/payments/refund')>()),
  externalRefundCeiling: vi.fn(async () => 112.1),
  claimRefund: vi.fn(async () => ({ status: 'cancelled', payment_status: 'paid' })),
  releaseRefund: vi.fn(async () => {}),
  refundAcrossPayments: vi.fn(async () => ({ refunded: 112.1, refunds: [{ id: 're_1', amount: 112.1, paymentId: 'pi_1' }] })),
}))

import { POST } from '@storefront/app/api/(public)/orders/[id]/refund/route'
import { queryOne, query, withTransaction } from '@/lib/shared/db'
import { sendPaymentStatusUpdate } from '@/lib/email'
import { refundAcrossPayments } from '@/lib/payments/refund'
import { getRazorpayForPayment } from '@/lib/payments/razorpay'

const ORDER = {
  id: 'o1',
  order_number: 'B-1',
  status: 'cancelled',
  payment_status: 'paid',
  total_amount: '112.10',
  currency: 'EUR',
  customer_name: 'Test User',
  customer_email: 'test@example.com',
  user_id: 'u1',
  original_order_id: null,
  users: { email: 'test@example.com', first_name: 'Test', last_name: 'User' },
}
const req = () => new Request('http://localhost/api/orders/o1/refund', { method: 'POST', body: JSON.stringify({ reason: 'cancelled' }) }) as any

describe('POST /api/orders/[id]/refund for a card paid through Stripe', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('refunds through refundAcrossPayments, not Razorpay, and marks the order refunded', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(ORDER as any).mockResolvedValueOnce({ id: 'p1' } as any)
    const res = await POST(req(), { params: Promise.resolve({ id: 'o1' }) })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ success: true, refundIds: ['re_1'], totalRefunded: 112.1 })
    expect(refundAcrossPayments).toHaveBeenCalledWith({ orderId: 'o1', amount: 112.1, orderRef: 'B-1', purpose: 'refund', tenantId: 't1' })
    expect(getRazorpayForPayment).not.toHaveBeenCalled()
    expect(vi.mocked(query).mock.calls.some(c => String(c[0]).includes("payment_gateway = 'stripe'"))).toBe(true)
  })

  it('keeps the order paid when a later payment refuses, and says what is still owed', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(ORDER as any).mockResolvedValueOnce({ id: 'p1' } as any)
    vi.mocked(refundAcrossPayments).mockRejectedValueOnce(Object.assign(new Error('Only 100.00 of 112.10 could be refunded.'), { refunds: [{ id: 're_1', amount: 100, paymentId: 'pi_1' }] }))
    const res = await POST(req(), { params: Promise.resolve({ id: 'o1' }) })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ success: true, refundIds: ['re_1'], totalRefunded: 100, stillOwed: 12.1 })
    expect(withTransaction).not.toHaveBeenCalled()
    expect(sendPaymentStatusUpdate).toHaveBeenCalledWith('test@example.com', 'Test User', 'B-1', 'o1', 'refunded', 100)
  })

  it('falls through to the Razorpay checks when the order has no Stripe payment', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(ORDER as any).mockResolvedValueOnce(null)
    const res = await POST(req(), { params: Promise.resolve({ id: 'o1' }) })
    expect(res.status).toBe(400)
    expect(refundAcrossPayments).not.toHaveBeenCalled()
  })
})
