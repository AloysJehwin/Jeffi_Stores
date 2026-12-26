import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('@/lib/marketplace/order-guard', async orig => ({ ...(await orig<typeof import('@/lib/marketplace/order-guard')>()), marketplaceRefusalFor: vi.fn(async () => null) }))

vi.mock('@/lib/auth/jwt', async () => {
  const { NextResponse } = await import('next/server')
  const { hasScope } = await vi.importActual<typeof import('@/lib/auth/scopes')>('@/lib/auth/scopes')
  const authenticateAdmin = vi.fn()
  return {
    authenticateAdmin,
    requireAdminScope: async (_req: unknown, scope: string | null) => {
      const admin = await authenticateAdmin()
      if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      if (scope && !hasScope(admin.role, admin.scopes, scope)) {
        return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
      }
      return admin
    },
  }
})
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: any) => fn({ query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }) })),
  resolveRequestTenant: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/lib/orders/entitlements', () => ({ revokeOrderEntitlements: vi.fn().mockResolvedValue(0) }))
vi.mock('@/lib/email', () => ({
  sendPaymentStatusUpdate: vi.fn().mockResolvedValue(undefined),
}))
const rzpFor = vi.hoisted(() => vi.fn())
// Refunds ask for the account that collected each payment; here every payment is on whatever the test set as the store's instance.
vi.mock('@/lib/payments/razorpay', () => ({
  getRazorpayForPayment: async (o: { tenantId?: string }) => (await rzpFor(o.tenantId)).instance,
  getRazorpayInstanceFor: rzpFor,
  isRazorpayEnabled: vi.fn().mockReturnValue(true),
}))
vi.mock('@/lib/payments/route-settlement', () => ({
  applyRouteRefund: vi.fn().mockResolvedValue({ status: 'recorded', reversedPaise: 0, unrecoveredPaise: 0 }),
}))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: vi.fn().mockResolvedValue({ rows: [] }) }),
}))
vi.mock('@/lib/shared/activity', () => ({
  logActivity: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/google-ads/conversions/queue', () => ({ queueAdsConversion: vi.fn(async () => ({ action: 'none', reason: 'test' })) }))
vi.mock('@/lib/payments/refund', async orig => ({
  ...(await orig<typeof import('@/lib/payments/refund')>()),
  recordExternalRefund: vi.fn(async () => {}),
  externalRefundCeiling: vi.fn(async () => null),
  claimRefund: vi.fn(async () => ({ status: 'cancelled', payment_status: 'paid' })),
  releaseRefund: vi.fn(async () => {}),
}))

import { POST } from '@storefront/app/api/(public)/orders/[id]/refund/route'
import * as jwt from '@/lib/auth/jwt'
import * as db from '@/lib/shared/db'
import * as razorpayLib from '@/lib/payments/razorpay'
import * as routeSettlement from '@/lib/payments/route-settlement'
import { revokeOrderEntitlements } from '@/lib/orders/entitlements'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'
import { claimRefund, externalRefundCeiling, recordExternalRefund, releaseRefund } from '@/lib/payments/refund'
import { sendPaymentStatusUpdate } from '@/lib/email'

const ADMIN = { adminId: 'admin-1', username: 'admin', role: 'super_admin', scopes: ['orders:write'] }
const PARAMS = { params: Promise.resolve({ id: 'order-123' }) }

const MOCK_ORDER = {
  id: 'order-123',
  order_number: 'ORD-001',
  status: 'cancelled',
  payment_status: 'paid',
  total_amount: '500',
  customer_name: 'Test User',
  customer_email: 'test@example.com',
  user_id: 'user-1',
  original_order_id: null,
  users: { email: 'test@example.com', first_name: 'Test', last_name: 'User' },
}

const MOCK_PAYMENT = {
  id: 'pay-1',
  transaction_id: 'pay_rzp_123',
  amount: '500',
  gateway_response: '{}',
}

function makeRequest() {
  return new Request('http://localhost/api/orders/order-123/refund', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
}

describe('POST /api/orders/[id]/refund', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    vi.mocked(db.queryMany).mockResolvedValue([] as any)
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true)
  })

  it('returns 401 when not admin', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(401)
  })

  it('returns 403 when the admin lacks orders:write', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue({ ...ADMIN, role: 'viewer', scopes: ['orders:read'] } as any)
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(403)
  })

  it('returns 404 when order not found', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(null)
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(404)
  })

  it('returns 400 when order is not cancelled or returned', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...MOCK_ORDER, status: 'pending' })
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/cancelled or returned/i)
  })

  it('returns 400 when order not paid', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...MOCK_ORDER, payment_status: 'unpaid' })
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/not been paid/i)
  })

  it('returns 400 when razorpay not enabled', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER)
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(false)
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/not configured/i)
  })

  it('returns 400 when no payment record found', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER)
    vi.mocked(db.queryMany).mockResolvedValueOnce([] as any) // no completed payments
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    // isRazorpayEnabled passes, then payment records lookup returns none
    expect(body.error).toMatch(/No Razorpay payment record|not configured/i)
  })

  it('processes refund successfully', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER)
    vi.mocked(db.queryMany).mockResolvedValueOnce([MOCK_PAYMENT] as any)
    const mockRefund = vi.fn().mockResolvedValue({ id: 'rfnd_123' })
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({
      instance: { payments: { refund: mockRefund } },
    } as any)
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    // Refund now covers every completed payment; refundIds is an array.
    expect(body.refundIds).toEqual(['rfnd_123'])
    expect(body.totalRefunded).toBe(500)
    expect(mockRefund).toHaveBeenCalledWith('pay_rzp_123', { amount: 50000 })
  })

  it('re-checks the Google Ads conversion once the refund is recorded', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...MOCK_ORDER, gclid: 'Cj0KCQ', gbraid: null, wbraid: null })
    vi.mocked(db.queryMany).mockResolvedValueOnce([MOCK_PAYMENT] as any)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({
      instance: { payments: { refund: vi.fn().mockResolvedValue({ id: 'rfnd_9' }) } },
    } as any)
    expect((await POST(makeRequest() as any, PARAMS)).status).toBe(200)
    expect(queueAdsConversion).toHaveBeenCalledWith('order-123', expect.objectContaining({ gclid: 'Cj0KCQ' }))
  })

  it('revokes every digital line on a full (cancelled-order) refund', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER)
    vi.mocked(db.queryMany).mockResolvedValueOnce([MOCK_PAYMENT] as any)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({
      instance: { payments: { refund: vi.fn().mockResolvedValue({ id: 'rfnd_1' }) } },
    } as any)
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(200)
    expect(revokeOrderEntitlements).toHaveBeenCalledWith(expect.anything(), { orderId: 'order-123', reason: 'refund' })
  })

  it('does not revoke digital access when refunding a return', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...MOCK_ORDER, status: 'returned' })
    vi.mocked(db.queryMany).mockResolvedValueOnce([MOCK_PAYMENT] as any)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({
      instance: { payments: { refund: vi.fn().mockResolvedValue({ id: 'rfnd_2' }) } },
    } as any)
    await POST(makeRequest() as any, PARAMS)
    expect(revokeOrderEntitlements).not.toHaveBeenCalled()
  })

  it('processes refund for returned order', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...MOCK_ORDER, status: 'returned' })
    vi.mocked(db.queryMany).mockResolvedValueOnce([MOCK_PAYMENT] as any)
    const mockRefund = vi.fn().mockResolvedValue({ id: 'rfnd_456' })
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({
      instance: { payments: { refund: mockRefund } },
    } as any)
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.refundIds).toEqual(['rfnd_456'])
  })

  it('returns 500 on razorpay gateway error', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER)
    vi.mocked(db.queryMany).mockResolvedValueOnce([MOCK_PAYMENT] as any)
    const mockRefund = vi.fn().mockRejectedValue(new Error('Gateway error'))
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({
      instance: { payments: { refund: mockRefund } },
    } as any)
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(500)
  })

  it('asks the shared helper to claw back the tenant share', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER)
    vi.mocked(db.queryMany).mockResolvedValueOnce([MOCK_PAYMENT] as any)
    const mockRefund = vi.fn().mockResolvedValue({ id: 'rfnd_123' })
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({
      instance: { payments: { refund: mockRefund } },
    } as any)
    vi.mocked(routeSettlement.applyRouteRefund).mockResolvedValue({
      status: 'recorded',
      reversedPaise: 386,
      unrecoveredPaise: 0,
    })
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(200)
    // The helper owns the own-vs-platform + capping rules; the route passes the refund id, buyer
    // amount in paise and order ref.
    expect(routeSettlement.applyRouteRefund).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 'pay_rzp_123', refundId: 'rfnd_123', refundPaise: 50000 })
    )
  })

  it('still refunds the buyer when the clawback cannot be recovered', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER)
    vi.mocked(db.queryMany).mockResolvedValueOnce([MOCK_PAYMENT] as any)
    const mockRefund = vi.fn().mockResolvedValue({ id: 'rfnd_123' })
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({
      instance: { payments: { refund: mockRefund } },
    } as any)
    // Linked account had no floating balance — Razorpay hard-fails the reversal.
    vi.mocked(routeSettlement.applyRouteRefund).mockResolvedValue({
      status: 'recorded',
      reversedPaise: 0,
      unrecoveredPaise: 386,
    })
    const res = await POST(makeRequest() as any, PARAMS)
    // The buyer is never held hostage to the tenant's balance.
    expect(res.status).toBe(200)
    expect(mockRefund).toHaveBeenCalled()
  })

  it('answers 409 and sends nothing while another refund of the order is under way', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER)
    vi.mocked(claimRefund).mockResolvedValueOnce(null)
    const mockRefund = vi.fn()
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: { payments: { refund: mockRefund } } } as any)
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('refund_busy')
    expect(mockRefund).not.toHaveBeenCalled()
    expect(releaseRefund).not.toHaveBeenCalled()
  })

  it('answers 409 when the order was refunded meanwhile, and lets it go', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER)
    vi.mocked(claimRefund).mockResolvedValueOnce({ status: 'cancelled', payment_status: 'refunded' })
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('already_refunded')
    expect(releaseRefund).toHaveBeenCalledWith('order-123')
  })

  it('lets the order go after the refund and after a refusal', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER).mockResolvedValueOnce(MOCK_ORDER)
    vi.mocked(db.queryMany).mockResolvedValueOnce([MOCK_PAYMENT] as any)
    const mockRefund = vi.fn().mockResolvedValueOnce({ id: 'rfnd_1' }).mockRejectedValueOnce(new Error('Gateway error'))
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: { payments: { refund: mockRefund } } } as any)
    expect((await POST(makeRequest() as any, PARAMS)).status).toBe(200)
    expect(claimRefund).toHaveBeenCalledWith('order-123', 'order-123')
    expect(releaseRefund).toHaveBeenCalledTimes(1)
    vi.mocked(db.queryMany).mockResolvedValueOnce([MOCK_PAYMENT] as any)
    expect((await POST(makeRequest() as any, PARAMS)).status).toBe(500)
    expect(releaseRefund).toHaveBeenCalledTimes(2)
  })

  it('keeps the order paid and says what is still owed when a later payment refuses', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...MOCK_ORDER, total_amount: '800' })
    vi.mocked(db.queryMany).mockResolvedValueOnce([
      { id: 'pay-1', transaction_id: 'pay_a', amount: '500', gateway_response: '{}' },
      { id: 'pay-2', transaction_id: 'pay_b', amount: '300', gateway_response: '{}' },
    ] as any)
    const mockRefund = vi.fn().mockResolvedValueOnce({ id: 'rfnd_a' }).mockRejectedValueOnce({ statusCode: 400, error: { description: 'The payment is too old to refund' } })
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: { payments: { refund: mockRefund } } } as any)
    const res = await POST(makeRequest() as any, PARAMS)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ refundIds: ['rfnd_a'], totalRefunded: 500, stillOwed: 300, refundNote: 'The payment is too old to refund' })
    // The payment that gave its money back is booked at once; the other and the order stay as they were.
    expect(db.query).toHaveBeenCalledWith(expect.stringMatching(/UPDATE payments SET status = 'refunded'/), [expect.any(String), 'pay-1'])
    expect(db.query).not.toHaveBeenCalledWith(expect.stringMatching(/UPDATE payments SET status = 'refunded'/), [expect.any(String), 'pay-2'])
    expect(db.withTransaction).not.toHaveBeenCalled()
    expect(revokeOrderEntitlements).not.toHaveBeenCalled()
    // The mail names what went back.
    expect(sendPaymentStatusUpdate).toHaveBeenCalledWith('test@example.com', 'Test User', 'ORD-001', 'order-123', 'refunded', 500)
  })

  describe('a refund made another way', () => {
    const recorded = (amount: number) =>
      new Request('http://localhost/api/orders/order-123/refund', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ external: { method: 'bank_transfer', reference: 'UTR123' }, amount }),
      })
    const closesPayments = () =>
      expect(db.query).toHaveBeenCalledWith(expect.stringMatching(/UPDATE payments SET status = 'refunded'.*WHERE order_id = \$1 AND status = 'completed'/), ['order-123'])

    beforeEach(() => {
      vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
      vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER).mockResolvedValueOnce({ id: 'order-123' })
      vi.mocked(externalRefundCeiling).mockResolvedValue(500)
    })

    it('books part of what was paid as a partial refund, and the payments still close', async () => {
      const res = await POST(recorded(200) as any, PARAMS)
      expect(res.status).toBe(200)
      expect((await res.json()).totalRefunded).toBe(200)
      expect(recordExternalRefund).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'order-123', amount: 200, full: false, purpose: 'order_refund' }))
      closesPayments()
    })

    it('books it in full when all of it went back', async () => {
      expect((await POST(recorded(500) as any, PARAMS)).status).toBe(200)
      expect(recordExternalRefund).toHaveBeenCalledWith(expect.objectContaining({ amount: 500, full: true }))
      closesPayments()
    })

    it('after the gateway gave back part, records exactly the rest, in full', async () => {
      vi.mocked(db.queryMany).mockImplementation((async (sql: string) => (/SUM\(mb\.amount\)/.test(sql) ? [{ back: '200' }] : [])) as any)
      const rest = new Request('http://localhost/api/orders/order-123/refund', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ external: { method: 'bank_transfer', reference: 'UTR123' } }),
      })
      const res = await POST(rest as any, PARAMS)
      expect(res.status).toBe(200)
      expect((await res.json()).totalRefunded).toBe(300)
      expect(recordExternalRefund).toHaveBeenCalledWith(expect.objectContaining({ amount: 300, full: true }))
      expect(claimRefund).toHaveBeenCalledWith('order-123', 'order-123')
      expect(releaseRefund).toHaveBeenCalledWith('order-123')
    })

    it('names what was paid as the store writes money', async () => {
      const most = async (currency?: string) => {
        vi.mocked(db.queryOne).mockReset().mockResolvedValueOnce({ ...MOCK_ORDER, ...(currency ? { currency } : {}) })
        vi.mocked(externalRefundCeiling).mockResolvedValueOnce(1509.3)
        const res = await POST(recorded(1524.3) as any, PARAMS)
        expect(res.status).toBe(400)
        return (await res.json()).error
      }
      expect(await most()).toBe('At most ₹1,509.30 was paid on this order.')
      expect(await most('EUR')).toBe('At most €1,509.30 was paid on this order.')
      vi.mocked(db.queryOne).mockReset()
    })

    it('after the gateway gave back part, refuses more than the rest', async () => {
      vi.mocked(db.queryMany).mockImplementation((async (sql: string) => (/SUM\(mb\.amount\)/.test(sql) ? [{ back: '200' }] : [])) as any)
      const res = await POST(recorded(400) as any, PARAMS)
      expect(res.status).toBe(400)
      expect((await res.json()).error).toBe('At most ₹300.00 is still owed on this order.')
      expect(recordExternalRefund).not.toHaveBeenCalled()
      vi.mocked(db.queryOne).mockReset()
    })

    it('answers 409 while a refund through the gateway is under way', async () => {
      vi.mocked(claimRefund).mockResolvedValueOnce(null)
      const res = await POST(recorded(200) as any, PARAMS)
      expect(res.status).toBe(409)
      expect(recordExternalRefund).not.toHaveBeenCalled()
      vi.mocked(db.queryOne).mockReset()
    })
  })
})
