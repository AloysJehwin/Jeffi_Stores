import { describe, it, expect, vi, beforeEach } from 'vitest'
import crypto from 'crypto'

const txQuery = vi.fn()
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn().mockResolvedValue(null),
  queryMany: vi.fn().mockResolvedValue([]),
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: any) => fn({ query: txQuery })),
}))
vi.mock('@/lib/orders/entitlements', () => ({ revokeOrderEntitlements: vi.fn().mockResolvedValue(1) }))
vi.mock('@/lib/payments/route-settlement', () => ({
  recordCapturedPayment: vi.fn(),
  applyTransferState: vi.fn().mockResolvedValue('noop'),
  applySettlementProcessed: vi.fn().mockResolvedValue(0),
  applyRouteRefund: vi.fn().mockResolvedValue({ status: 'recorded', reversedPaise: 0, unrecoveredPaise: 0 }),
}))
vi.mock('@/lib/payments/razorpay', () => ({ getRazorpayInstanceFor: vi.fn().mockRejectedValue(new Error('no keys')), getCentralRazorpay: async () => ({ payments: { fetch: async () => ({ notes: {} }) }, orders: { fetch: async () => ({ notes: {} }) } }) }))
vi.mock('@/lib/tenant-registry/host-resolution', () => ({
  lookupTenantContextById: vi.fn().mockResolvedValue({ tenantId: 't-1', slug: 'acme' }),
}))
vi.mock('@/lib/tenancy/tenant-context', () => ({
  getCurrentTenant: vi.fn().mockReturnValue(null),
  FLAGSHIP_TENANT_ID: '00000000-0000-0000-0000-000000000000',
  runWithTenantContext: vi.fn(async (_ctx: any, fn: any) => fn()),
}))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: vi.fn().mockResolvedValue({ rows: [] }) }),
}))
vi.mock('@/lib/email', () => ({}))
vi.mock('@/lib/google-ads/conversions/queue', () => ({ queueAdsConversion: vi.fn(async () => ({ action: 'none', reason: 'test' })) }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: vi.fn().mockResolvedValue({}) }))

// The central account's webhook secret; the env var stands in for what the controller saves.
vi.mock('@/lib/integrations/central', () => ({ centralRazorpay: async () => (process.env.RAZORPAY_WEBHOOK_SECRET ? { key_id: 'rzp_test_k', key_secret: 's', webhook_secret: process.env.RAZORPAY_WEBHOOK_SECRET } : null) }))

import { POST } from '@controller/app/api/(public)/webhooks/razorpay/route'
import * as db from '@/lib/shared/db'
import { revokeOrderEntitlements } from '@/lib/orders/entitlements'
import { applyRouteRefund } from '@/lib/payments/route-settlement'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'

const SECRET = 'whsec'
function refundEvent(refund: any) {
  const body = JSON.stringify({ event: 'refund.processed', payload: { refund: { entity: refund } } })
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('hex')
  return new Request('http://localhost/api/webhooks/razorpay', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig },
    body,
  }) as any
}

describe('Razorpay refund webhook — vault revocation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.RAZORPAY_WEBHOOK_SECRET = SECRET
    vi.mocked(db.query).mockResolvedValue({ rows: [{ order_id: 'ord-1' }], rowCount: 1 } as any)
    vi.mocked(db.queryOne).mockImplementation(async (sql: string) =>
      (/FROM payments/.test(sql) ? { order_id: 'ord-1', amount: '500.00' } : { order_number: 'JS-1' }) as any
    )
    txQuery.mockResolvedValue({ rows: [{ order_number: 'JS-1', total_amount: '500.00' }] })
  })

  it('revokes all digital lines inside the tenant on a full refund', async () => {
    const res = await POST(refundEvent({ payment_id: 'pay_1', amount: 50000, notes: { tenant_id: 't-1' } }))
    expect(res.status).toBe(200)
    expect(runWithTenantContext).toHaveBeenCalled()
    expect(revokeOrderEntitlements).toHaveBeenCalledWith(expect.anything(), { orderId: 'ord-1', reason: 'refund' })
    expect(applyRouteRefund).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't-1', paymentId: 'pay_1', orderRef: 'JS-1' }))
  })

  it('re-checks the Google Ads conversion for the refunded order inside the tenant', async () => {
    await POST(refundEvent({ payment_id: 'pay_1', amount: 50000, notes: { tenant_id: 't-1' } }))
    expect(queueAdsConversion).toHaveBeenCalledWith('ord-1')
  })

  it('books a partial refund on the payment without marking the order refunded', async () => {
    await POST(refundEvent({ payment_id: 'pay_1', amount: 10000, notes: { tenant_id: 't-1' } }))
    expect(revokeOrderEntitlements).not.toHaveBeenCalled()
    expect(txQuery).not.toHaveBeenCalled()
    expect(vi.mocked(db.query).mock.calls.some(([sql]) => /partial_refunds/.test(String(sql)))).toBe(true)
    expect(applyRouteRefund).toHaveBeenCalled()
  })

  it('is a no-op when the app already recorded the refund', async () => {
    vi.mocked(db.queryOne).mockResolvedValue(null)
    await POST(refundEvent({ payment_id: 'pay_1', amount: 50000, notes: { tenant_id: 't-1' } }))
    expect(revokeOrderEntitlements).not.toHaveBeenCalled()
    expect(applyRouteRefund).not.toHaveBeenCalled()
  })

  it('still returns 200 when the revoke throws', async () => {
    vi.mocked(revokeOrderEntitlements).mockRejectedValueOnce(new Error('db down'))
    const res = await POST(refundEvent({ payment_id: 'pay_1', amount: 50000, notes: { tenant_id: 't-1' } }))
    expect(res.status).toBe(200)
    expect(applyRouteRefund).toHaveBeenCalled()
  })
})
