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
  query: vi.fn(),
  queryMany: vi.fn().mockResolvedValue([]),
  withTransaction: vi.fn(),
  resolveRequestTenant: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/lib/email', () => ({
  sendReturnStatusEmail: vi.fn().mockResolvedValue(undefined),
  sendPaymentStatusUpdate: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/orders/inventory-deduct', () => ({
  deductOrderStock: vi.fn().mockResolvedValue(undefined),
  InsufficientStockError: class extends Error {},
}))
const rzpFor = vi.hoisted(() => vi.fn())
// Refunds ask for the account that collected each payment; here every payment is on whatever the test set as the store's instance.
vi.mock('@/lib/payments/razorpay', () => ({
  getRazorpayForPayment: async (o: { tenantId?: string }) => (await rzpFor(o.tenantId)).instance,
  getCentralRazorpay: vi.fn(),
  getRazorpayInstanceFor: rzpFor,
  isRazorpayEnabled: vi.fn().mockReturnValue(false),
}))
vi.mock('@/lib/payments/route-settlement', () => ({
  applyRouteRefund: vi.fn().mockResolvedValue({ status: 'recorded', reversedPaise: 0, unrecoveredPaise: 0 }),
}))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: vi.fn().mockResolvedValue({ rows: [] }) }),
}))
vi.mock('@/lib/shared/auto-tasks', () => ({
  createAutoTask: vi.fn().mockResolvedValue(undefined),
  completeAutoTask: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/shared/activity', () => ({
  logActivity: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/payments/refund', async orig => ({
  ...(await orig<typeof import('@/lib/payments/refund')>()),
  claimRefund: vi.fn(async () => ({ status: 'return_received', payment_status: 'paid' })),
  releaseRefund: vi.fn(async () => {}),
}))
vi.mock('@/lib/orders/order-stock', () => ({
  restoreOrderStock: vi.fn().mockResolvedValue(undefined),
}))

import { orderAddressSql } from '@jeffi/gst'
import { POST } from '@storefront/app/api/(public)/orders/[id]/return-review/route'
import * as jwt from '@/lib/auth/jwt'
import * as db from '@/lib/shared/db'
import * as razorpayLib from '@/lib/payments/razorpay'
import * as routeSettlement from '@/lib/payments/route-settlement'
import { deductOrderStock } from '@/lib/orders/inventory-deduct'
import * as email from '@/lib/email'
import * as activity from '@/lib/shared/activity'
import * as autoTasks from '@/lib/shared/auto-tasks'
import * as orderStock from '@/lib/orders/order-stock'
import { claimRefund, releaseRefund } from '@/lib/payments/refund'
import { invalidateStoreRegionCache } from '@/lib/region/store-region-server'

const ADMIN = { adminId: 'admin-1', username: 'admin', role: 'super_admin', scopes: ['orders:write'] }
const PARAMS = { params: Promise.resolve({ id: 'order-123' }) }

const MOCK_ORDER = {
  id: 'order-123',
  order_number: 'ORD-001',
  status: 'return_requested',
  payment_status: 'paid',
  total_amount: '500',
  customer_name: 'Test User',
  customer_email: 'test@example.com',
  user_id: 'user-1',
  original_order_id: null,
  users: { email: 'test@example.com', first_name: 'Test', last_name: 'User' },
}

const MOCK_RETURN_REQUEST = {
  id: 'rr-1',
  order_id: 'order-123',
  user_id: 'user-1',
  type: 'refund',
  reason: 'defective',
  status: 'pending',
}

function makeRequest(body: unknown) {
  return new Request('http://localhost/api/orders/order-123/return-review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('POST /api/orders/[id]/return-review', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Drop any leftover mockResolvedValueOnce queue from a prior test (the refund path now makes
    // a second queryMany call for payments, so an unconsumed once-value would leak forward).
    vi.mocked(db.queryMany).mockReset()
    vi.mocked(db.queryOne).mockReset()
    vi.mocked(db.queryMany).mockResolvedValue([])
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => {
      const client = { query: vi.fn().mockResolvedValue({ rows: [] }) }
      return fn(client)
    })
  })

  it('returns 401 when not authenticated', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    const res = await POST(makeRequest({ action: 'approve' }) as any, PARAMS)
    expect(res.status).toBe(401)
  })

  it('returns 403 when the admin lacks orders:write', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue({ ...ADMIN, role: 'viewer', scopes: ['orders:read'] } as any)
    const res = await POST(makeRequest({ action: 'approve' }) as any, PARAMS)
    expect(res.status).toBe(403)
  })

  it('returns 400 for invalid action', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    const res = await POST(makeRequest({ action: 'invalid' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Invalid action/i)
  })

  it('returns 400 when rejecting without adminNotes', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    const res = await POST(makeRequest({ action: 'reject', adminNotes: '' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Admin notes are required/i)
  })

  it('returns 404 when order not found', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(null)
    const res = await POST(makeRequest({ action: 'approve' }) as any, PARAMS)
    expect(res.status).toBe(404)
  })

  it('returns 404 when no active return request found', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER).mockResolvedValueOnce(null)
    const res = await POST(makeRequest({ action: 'approve' }) as any, PARAMS)
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toMatch(/No active return request/i)
  })

  it('returns 400 when approving but order not in return_requested status', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'delivered' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'approve' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Cannot approve/i)
  })

  it('approves a return request successfully', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'approve', adminNotes: 'OK' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.newStatus).toBe('return_approved')
  })

  it('has staff book a pickup in India, and arrange the return abroad', async () => {
    const task = async () => {
      invalidateStoreRegionCache()
      vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
      vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
      expect((await POST(makeRequest({ action: 'approve' }) as any, PARAMS)).status).toBe(200)
      invalidateStoreRegionCache()
      return vi.mocked(autoTasks.createAutoTask).mock.calls.at(-1)![0].title
    }
    expect(await task()).toBe('Schedule return pickup for #ORD-001')
    vi.mocked(db.queryMany).mockImplementation(async (sql: string) => (sql.includes('site_settings') ? [{ key: 'store_country', value: 'DE' }] : []) as any)
    expect(await task()).toBe('Arrange the return for #ORD-001')
  })

  it('rejects a return request with notes', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'reject', adminNotes: 'Not eligible' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.newStatus).toBe('return_rejected')
  })

  it('returns 400 when mark_received but order not return_approved', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_requested' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'mark_received' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Cannot mark received/i)
  })

  it('marks return received successfully', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_approved' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'mark_received', returnTrackingNumber: 'TRK123' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.newStatus).toBe('return_received')
  })

  it('returns 400 when processing but order not return_received', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_approved' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Cannot process/i)
  })

  it('processes a refund return (no razorpay) successfully', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(false)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.newStatus).toBe('returned')
  })

  it('processes replacement return and creates new order', async () => {
    const replacementReturnRequest = { ...MOCK_RETURN_REQUEST, type: 'replacement' }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce(replacementReturnRequest)
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi.fn().mockResolvedValue({
          rows: [{ id: 'new-order-id', order_number: 'RPL-ORD-001' }],
        }),
      }
      return fn(client)
    })
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.newStatus).toBe('returned')
  })

  it('returns 400 when rejecting an order not in return_requested status', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'delivered' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'reject', adminNotes: 'Not eligible' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Cannot reject/i)
  })

  it('processes refund with razorpay enabled and payment record present', async () => {
    const razorpayMock = {
      payments: { refund: vi.fn().mockResolvedValue({ id: 'rfnd_123' }) },
    }
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: razorpayMock } as any)

    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...MOCK_ORDER,
        status: 'return_received',
        payment_status: 'paid',
        original_order_id: null,
      })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)

    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'pmt-1', transaction_id: 'pay_abc', amount: '500', gateway_response: '{}' }])

    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi.fn().mockResolvedValue({ rows: [{ product_id: 'p1', variant_id: null, quantity: '1' }] }),
      }
      return fn(client)
    })

    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.newStatus).toBe('returned')
  })

  it('processes refund without razorpay — restock=false skips inventory update', async () => {
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(false)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi.fn().mockResolvedValue({ rows: [] }),
      }
      return fn(client)
    })

    const res = await POST(makeRequest({ action: 'process', restock: false }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.newStatus).toBe('returned')
  })

  it('returns 500 on unexpected error', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockRejectedValue(new Error('DB error'))
    const res = await POST(makeRequest({ action: 'approve' }) as any, PARAMS)
    expect(res.status).toBe(500)
  })

  // --- approve: order has no user_id (skips createAutoTask + logActivity) ---

  it('approves return for guest order (no user_id)', async () => {
    const guestOrder = { ...MOCK_ORDER, user_id: null, users: null }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(guestOrder).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'approve' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.newStatus).toBe('return_approved')
  })

  // --- approve: email falls back to customer_email when users object is null ---

  it('approves return and uses customer_email fallback when users is null', async () => {
    const guestOrder = { ...MOCK_ORDER, users: null, customer_name: 'Guest User', customer_email: 'guest@example.com' }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(guestOrder).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'approve' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
  })

  // --- reject: no user_id (skips logActivity) ---

  it('rejects return for guest order (no user_id)', async () => {
    const guestOrder = { ...MOCK_ORDER, user_id: null, users: null }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(guestOrder).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'reject', adminNotes: 'Not eligible' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.newStatus).toBe('return_rejected')
  })

  // --- mark_received: no user_id (skips createAutoTask + logActivity) ---

  it('marks return received for guest order (no user_id)', async () => {
    const guestOrder = { ...MOCK_ORDER, status: 'return_approved', user_id: null, users: null }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(guestOrder).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'mark_received' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.newStatus).toBe('return_received')
  })

  // --- process/refund: Razorpay enabled but no payment record found (falls through) ---

  it('processes refund when razorpay enabled but no payment record — falls through to manual path', async () => {
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received', payment_status: 'paid' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
      .mockResolvedValueOnce(null) // no payment record
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.newStatus).toBe('returned')
    expect(body.refundFailed).toBe(false)
  })

  it('closing a refund no gateway took says no money went back, unless the store had already recorded it', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(false)
    const close = async (payment_status: string) => {
      vi.mocked(db.queryOne)
        .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received', payment_status })
        .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
      return (await POST(makeRequest({ action: 'process' }) as any, PARAMS)).json()
    }
    const cod = await close('cod_collected')
    expect(cod).toMatchObject({ newStatus: 'returned', refundFailed: false, refunded: false })
    expect(email.sendPaymentStatusUpdate).not.toHaveBeenCalled()
    expect((await close('refunded')).refunded).toBe(true)
  })

  // --- process/refund: Razorpay enabled but payment record has no transaction_id ---

  it('processes refund when payment record has no transaction_id — falls through to manual path', async () => {
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received', payment_status: 'paid' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)

    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'pmt-1', transaction_id: null, amount: '500', gateway_response: '{}' }])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.refundFailed).toBe(false)
  })

  // Regression: a partial return refunded the buyer but never reversed the tenant's Route
  // share, so the platform absorbed the whole refund on every returned order.
  it('claws back the tenant Route share on a return refund', async () => {
    const razorpayMock = { payments: { refund: vi.fn().mockResolvedValue({ id: 'rfnd_1' }) } }
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true as any)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: razorpayMock } as any)
    vi.mocked(db.resolveRequestTenant).mockResolvedValue({ tenantId: 'tnt-1', slug: 't' } as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...MOCK_ORDER,
        status: 'return_received',
        payment_status: 'paid',
        original_order_id: null,
      })
      .mockResolvedValueOnce({ id: 'rr-1', type: 'refund', status: 'received', order_id: 'order-123' })

    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'pmt-1', transaction_id: 'pay_abc', amount: '500', gateway_response: '{}' }])
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) =>
      fn({ query: vi.fn().mockResolvedValue({ rows: [] }) })
    )

    await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(routeSettlement.applyRouteRefund).toHaveBeenCalled()
  })

  // Regression: a full return must refund across EVERY completed payment (initial charge + a
  // later variant-change top-up), not just one, or the buyer is under-refunded.
  it('spreads the refund across multiple completed payments', async () => {
    const refund = vi.fn().mockResolvedValue({ id: 'rfnd_x' })
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true as any)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: { payments: { refund } } } as any)
    vi.mocked(db.resolveRequestTenant).mockResolvedValue(null as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    // Order total 500; the real getBusinessValues deducts the RETURN_STANDARD_CHARGE default of
    // 100 → netRefundAmount 400. The first payment captured only 300, so the remaining 100 must
    // spill into the second payment — which the old single-payment LIMIT 1 lookup would miss.
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...MOCK_ORDER,
        total_amount: '500',
        status: 'return_received',
        payment_status: 'paid',
        original_order_id: null,
      })
      .mockResolvedValueOnce({ id: 'rr-1', type: 'refund', status: 'received', order_id: 'order-123' })
    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([]) // no item-level records → full order_total
      .mockResolvedValueOnce([
        { id: 'pmt-1', transaction_id: 'pay_initial', amount: '300', gateway_response: '{}' },
        { id: 'pmt-2', transaction_id: 'pay_topup', amount: '200', gateway_response: '{}' },
      ])
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) =>
      fn({ query: vi.fn().mockResolvedValue({ rows: [] }) })
    )

    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    // 400 net spread: 300 (all of pmt-1) then 100 (spill into pmt-2).
    expect(refund).toHaveBeenCalledTimes(2)
    expect(refund).toHaveBeenCalledWith('pay_initial', { amount: 30000 })
    expect(refund).toHaveBeenCalledWith('pay_topup', { amount: 10000 })
  })

  it('keeps no return charge back once the shopper withdrew from the purchase', async () => {
    const refund = vi.fn().mockResolvedValue({ id: 'rfnd_w' })
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true as any)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: { payments: { refund } } } as any)
    vi.mocked(db.resolveRequestTenant).mockResolvedValue(null as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    // Order total 500: without the withdrawal the RETURN_STANDARD_CHARGE default of 100 would leave 400.
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, total_amount: '500', status: 'return_received', payment_status: 'paid', original_order_id: null })
      .mockResolvedValueOnce({ id: 'rr-1', type: 'refund', status: 'received', order_id: 'order-123' })
      .mockResolvedValueOnce({ '?column?': 1 })
    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'pmt-1', transaction_id: 'pay_1', amount: '500', gateway_response: '{}' }])
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => fn({ query: vi.fn().mockResolvedValue({ rows: [] }) }))

    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect(vi.mocked(db.queryOne).mock.calls[2]).toEqual([expect.stringContaining('FROM withdrawal_requests'), ['order-123']])
    expect(refund).toHaveBeenCalledTimes(1)
    expect(refund).toHaveBeenCalledWith('pay_1', { amount: 50000 })
    expect(await res.json()).toMatchObject({ grossRefund: 500, charge: 0, netRefund: 500 })
  })

  it('refunds an older request, stored before its discount counted, no more than the order cost', async () => {
    const refund = vi.fn().mockResolvedValue({ id: 'rfnd_y' })
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true as any)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: { payments: { refund } } } as any)
    vi.mocked(db.resolveRequestTenant).mockResolvedValue(null as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, total_amount: '500', status: 'return_received', payment_status: 'paid', original_order_id: null })
      .mockResolvedValueOnce({ id: 'rr-1', type: 'refund', status: 'received', order_id: 'order-123' })
    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([
        { refund_amount: '450', quantity: '1', unit_price: '450', product_id: 'p1', variant_id: null, product_name: 'Widget' },
        { refund_amount: '250', quantity: '1', unit_price: '250', product_id: 'p2', variant_id: null, product_name: 'Gadget' },
      ])
      .mockResolvedValueOnce([{ id: 'pmt-1', transaction_id: 'pay_initial', amount: '500', gateway_response: '{}' }])
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => fn({ query: vi.fn().mockResolvedValue({ rows: [] }) }))

    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    // 700 asked, held to the order's 500, less the standard return charge of 100.
    expect(refund).toHaveBeenCalledWith('pay_initial', { amount: 40000 })
  })

  // --- process/refund: original_order_id set — fetches payment_status from parent order ---

  it('processes refund with original_order_id — looks up parent payment_status', async () => {
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(false)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...MOCK_ORDER,
        status: 'return_received',
        payment_status: 'paid',
        original_order_id: 'parent-order-1',
      })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
      .mockResolvedValueOnce({ payment_status: 'paid' }) // parent order payment_status
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.newStatus).toBe('returned')
  })

  // --- process/refund: restock=true (default) with variant items ---

  it('processes refund with restock — restocks variant items', async () => {
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(false)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi.fn().mockResolvedValue({
          rows: [{ product_id: 'p1', variant_id: 'v1', quantity: '2' }],
        }),
      }
      return fn(client)
    })
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
  })

  // --- process/refund: no user_id (skips logActivity) ---

  it('processes refund for guest order (no user_id)', async () => {
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(false)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received', user_id: null, users: null })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.newStatus).toBe('returned')
  })

  // --- process/refund: razorpay success + original_order_id (updates parent payment_status) ---

  it('processes razorpay refund and updates parent order when original_order_id is set', async () => {
    const razorpayMock = {
      payments: { refund: vi.fn().mockResolvedValue({ id: 'rfnd_456' }) },
    }
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: razorpayMock } as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...MOCK_ORDER,
        status: 'return_received',
        payment_status: 'paid',
        original_order_id: 'parent-order-1',
      })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
      .mockResolvedValueOnce({ payment_status: 'paid' }) // parent payment_status lookup

    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'pmt-1', transaction_id: 'pay_abc', amount: '500', gateway_response: '{}' }])
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi.fn().mockResolvedValue({ rows: [] }),
      }
      return fn(client)
    })
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.refundFailed).toBe(false)
  })

  it("a replacement carries the original order's kept addresses, not just the links to the address book", async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce({ ...MOCK_RETURN_REQUEST, type: 'replacement' })
    const client = { query: vi.fn().mockResolvedValue({ rows: [{ id: 'new-order-id', order_number: 'RPL-ORD-001' }] }) }
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => fn(client))
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const sql: string = client.query.mock.calls.find(c => /INSERT INTO orders/.test(c[0]))![0]
    expect(sql).toMatch(/shipping_address_id, shipping_address_snapshot, billing_address_id, billing_address_snapshot,/)
    expect(sql).toContain(`shipping_address_id, ${orderAddressSql('orders')},`)
    expect(sql).toContain(`billing_address_id, ${orderAddressSql('orders', 'billing')},`)
  })

  // --- process/replacement: restock=false skips inventory update ---

  it('processes replacement with restock=false — skips return-stock update', async () => {
    const replacementReturnRequest = { ...MOCK_RETURN_REQUEST, type: 'replacement' }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce(replacementReturnRequest)
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi.fn().mockResolvedValue({
          rows: [{ id: 'new-order-id', order_number: 'RPL-ORD-001' }],
        }),
      }
      return fn(client)
    })
    const res = await POST(makeRequest({ action: 'process', restock: false }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.newStatus).toBe('returned')
    expect(body.replacementOrderId).toBe('new-order-id')
  })

  // --- process/replacement: no user_id (skips logActivity) ---

  it('processes replacement for guest order (no user_id)', async () => {
    const replacementReturnRequest = { ...MOCK_RETURN_REQUEST, type: 'replacement' }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received', user_id: null, users: null })
      .mockResolvedValueOnce(replacementReturnRequest)
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi.fn().mockResolvedValue({
          rows: [{ id: 'new-order-id', order_number: 'RPL-ORD-001' }],
        }),
      }
      return fn(client)
    })
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.newStatus).toBe('returned')
  })

  // --- process: return type is neither refund nor replacement → 400 Unhandled action ---

  it('returns 400 when process action has unknown return type', async () => {
    const unknownTypeRequest = { ...MOCK_RETURN_REQUEST, type: 'exchange' }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce(unknownTypeRequest)
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Unhandled action/i)
  })

  // --- missing action field ---

  it('returns 400 when action is missing', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    const res = await POST(makeRequest({}) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Invalid action/i)
  })

  // --- reject: adminNotes is only whitespace ---

  it('returns 400 when adminNotes is only whitespace for reject', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    const res = await POST(makeRequest({ action: 'reject', adminNotes: '   ' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Admin notes are required/i)
  })

  // --- process/refund: item-level records present → refundAmount computed via reduce (line 212) ---

  it('processes refund using item-level records (sums refund_amount)', async () => {
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(false)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    // item-level return records → useItemLevel = true, reduce runs
    vi.mocked(db.queryMany).mockResolvedValueOnce([
      {
        refund_amount: '100.50',
        quantity: '1',
        unit_price: '100.50',
        product_id: 'p1',
        variant_id: null,
        product_name: 'Widget',
      },
      {
        refund_amount: '49.50',
        quantity: '1',
        unit_price: '49.50',
        product_id: 'p2',
        variant_id: null,
        product_name: 'Gadget',
      },
    ])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.newStatus).toBe('returned')
  })

  // --- process/refund: razorpay refund throws → catch sets refundFailed (line 285) ---

  it('marks refundFailed when razorpay refund throws', async () => {
    const razorpayMock = {
      payments: { refund: vi.fn().mockRejectedValue(new Error('gateway down')) },
    }
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: razorpayMock } as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...MOCK_ORDER,
        status: 'return_received',
        payment_status: 'paid',
        original_order_id: null,
      })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)

    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'pmt-1', transaction_id: 'pay_abc', amount: '500', gateway_response: '{}' }])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    // fell through to manual path, refundFailed flagged true
    expect(body.success).toBe(true)
    expect(body.newStatus).toBe('returned')
    expect(body.refundFailed).toBe(true)
  })

  // --- process/refund: gateway_response as object (not string) — JSON.parse branch not taken ---

  it('processes razorpay refund with object gateway_response', async () => {
    const razorpayMock = {
      payments: { refund: vi.fn().mockResolvedValue({ id: 'rfnd_obj' }) },
    }
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: razorpayMock } as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...MOCK_ORDER,
        status: 'return_received',
        payment_status: 'paid',
        original_order_id: null,
      })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)

    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'pmt-1', transaction_id: 'pay_abc', amount: '500', gateway_response: { existing: true } },
      ])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.refundFailed).toBe(false)
  })

  // --- process/refund: gateway_response is null — `|| {}` fallback branch ---

  it('processes razorpay refund with null gateway_response', async () => {
    const razorpayMock = {
      payments: { refund: vi.fn().mockResolvedValue({ id: 'rfnd_null' }) },
    }
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: razorpayMock } as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...MOCK_ORDER,
        status: 'return_received',
        payment_status: 'paid',
        original_order_id: null,
      })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)

    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'pmt-1', transaction_id: 'pay_abc', amount: '500', gateway_response: null }])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.refundFailed).toBe(false)
  })

  // --- process/replacement: item-level items → loop body runs (lines 377-406) with variant + product branches ---

  it('processes replacement with item-level items: keeps their units and takes the stock once', async () => {
    const replacementReturnRequest = { ...MOCK_RETURN_REQUEST, type: 'replacement' }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce(replacementReturnRequest)
      // v1 is still an active variant → no variant pick needed
      .mockResolvedValueOnce({ is_active: true })
    // item-level records → replacementItems = returnItems, loop executes both branches
    vi.mocked(db.queryMany).mockResolvedValueOnce([
      {
        refund_amount: '200',
        quantity: '2',
        unit_price: '100',
        product_id: 'p1',
        variant_id: 'v1',
        product_name: 'Variant Item',
        variant_name: 'Red',
        buy_mode: 'unit',
        buy_unit: null,
        sold_unit: 'box',
        sold_unit_factor: '12.000000',
        base_quantity: '24.0000',
      },
      {
        refund_amount: '50',
        quantity: '1',
        unit_price: '50',
        product_id: 'p2',
        variant_id: null,
        product_name: 'Plain Item',
        variant_name: null,
        buy_mode: null,
        buy_unit: null,
      },
    ])
    const client = {
      query: vi.fn().mockResolvedValue({ rows: [{ id: 'new-order-id', order_number: 'RPL-ORD-001' }] }),
    }
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => fn(client))
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.newStatus).toBe('returned')
    expect(body.replacementOrderId).toBe('new-order-id')
    // sold_unit, sold_unit_factor, base_quantity and is_digital of each new line
    const lines = client.query.mock.calls.filter(c => c[0].includes('INSERT INTO order_items')).map(c => c[1].slice(11))
    expect(lines).toEqual([['box', '12.000000', '24.0000', false], [null, null, null, false]])
    expect(vi.mocked(deductOrderStock).mock.calls).toEqual([['new-order-id', {}, client]])
  })

  // --- process/replacement: legacy (no item-level) → queryMany order_items fallback loop ---

  it('processes replacement falling back to all order_items (legacy, no item-level)', async () => {
    const replacementReturnRequest = { ...MOCK_RETURN_REQUEST, type: 'replacement' }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce(replacementReturnRequest)
    // first queryMany (return_request_items) empty → useItemLevel false
    // second queryMany (order_items) returns legacy items → loop runs
    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          quantity: '3',
          unit_price: '10',
          product_id: 'p9',
          variant_id: null,
          product_name: 'Legacy',
          variant_name: null,
          buy_mode: 'unit',
          buy_unit: null,
        },
      ])
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi.fn().mockResolvedValue({ rows: [{ id: 'legacy-new-order', order_number: 'RPL-ORD-001' }] }),
      }
      return fn(client)
    })
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.replacementOrderId).toBe('legacy-new-order')
    expect(vi.mocked(deductOrderStock)).toHaveBeenCalledExactlyOnceWith('legacy-new-order', {}, expect.anything())
  })

  // --- approve: userEmail present but userName empty → email send skipped ---

  it('approves when userName resolves empty (email skipped)', async () => {
    const orderNoName = { ...MOCK_ORDER, users: { email: 'e@x.com', first_name: '', last_name: '' }, customer_name: '' }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(orderNoName).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'approve' }) as any, PARAMS)
    expect(res.status).toBe(200)
    // userName is '' (falsy) so sendReturnStatusEmail must NOT be called
    expect(vi.mocked(email.sendReturnStatusEmail)).not.toHaveBeenCalled()
  })

  // --- approve: replacement-type return request → activity summary says "Replacement" ---

  it('approves a replacement-type return (activity summary uses Replacement)', async () => {
    const replacementReq = { ...MOCK_RETURN_REQUEST, type: 'replacement' }
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER).mockResolvedValueOnce(replacementReq)
    const res = await POST(makeRequest({ action: 'approve' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect(vi.mocked(activity.logActivity)).toHaveBeenCalledWith(
      expect.objectContaining({
        summary: expect.stringMatching(/Replacement approved/),
      })
    )
  })
})

// --- Fire-and-forget side effects that reject: exercises every inline `.catch(() => {})` ---
// These callbacks are separate functions in v8's coverage; they only run when the awaited
// side-effect promise rejects. Each block drives one action path with all side effects failing.

describe('POST /api/orders/[id]/return-review — rejected side-effects hit .catch handlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Drop any leftover mockResolvedValueOnce queue from a prior test (the refund path now makes
    // a second queryMany call for payments, so an unconsumed once-value would leak forward).
    vi.mocked(db.queryMany).mockReset()
    vi.mocked(db.queryOne).mockReset()
    vi.mocked(db.queryMany).mockResolvedValue([])
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi.fn().mockResolvedValue({ rows: [{ id: 'new-order-id', order_number: 'RPL-ORD-001' }] }),
      }
      return fn(client)
    })
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    // Make every fire-and-forget dependency reject so its `.catch(() => {})` runs
    vi.mocked(email.sendReturnStatusEmail).mockRejectedValue(new Error('email fail'))
    vi.mocked(email.sendPaymentStatusUpdate).mockRejectedValue(new Error('email fail'))
    vi.mocked(autoTasks.createAutoTask).mockRejectedValue(new Error('task fail'))
    vi.mocked(autoTasks.completeAutoTask).mockRejectedValue(new Error('task fail'))
    vi.mocked(activity.logActivity).mockRejectedValue(new Error('activity fail'))
    vi.mocked(orderStock.restoreOrderStock).mockRejectedValue(new Error('restock fail'))
  })

  it('approve path: swallows all rejected side effects', async () => {
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'approve' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).newStatus).toBe('return_approved')
  })

  it('reject path: swallows all rejected side effects', async () => {
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_ORDER).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'reject', adminNotes: 'no' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).newStatus).toBe('return_rejected')
  })

  it('mark_received path: swallows all rejected side effects', async () => {
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_approved' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'mark_received', returnTrackingNumber: 'TRK1' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).newStatus).toBe('return_received')
  })

  it('process refund (manual path): swallows all rejected side effects', async () => {
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(false)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).newStatus).toBe('returned')
  })

  it('process refund (razorpay success path): swallows all rejected side effects', async () => {
    const razorpayMock = { payments: { refund: vi.fn().mockResolvedValue({ id: 'rfnd' }) } }
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true)
    vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: razorpayMock } as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received', payment_status: 'paid' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)

    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'pmt-1', transaction_id: 'pay_abc', amount: '500', gateway_response: '{}' }])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.newStatus).toBe('returned')
    expect(body.refundFailed).toBe(false)
  })

  it('process replacement path: swallows all rejected side effects', async () => {
    const replacementReturnRequest = { ...MOCK_RETURN_REQUEST, type: 'replacement' }
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...MOCK_ORDER, status: 'return_received' })
      .mockResolvedValueOnce(replacementReturnRequest)
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).newStatus).toBe('returned')
  })
})

describe('POST /api/orders/[id]/return-review — money still owed, unpaid orders, replacements', () => {
  const RECEIVED = { ...MOCK_ORDER, status: 'return_received', payment_status: 'paid', original_order_id: null }
  const line = (over: Record<string, unknown> = {}) => ({ order_item_id: 'oi-1', refund_amount: '1200', quantity: '1', unit_price: '1200', product_id: 'p1', variant_id: null, product_name: 'Lamp', ...over })
  let tx: { query: ReturnType<typeof vi.fn> }
  const sql = (re: RegExp) => tx.query.mock.calls.filter(c => re.test(c[0]))
  const rows = (items: unknown[], payments: unknown[] = []) =>
    vi.mocked(db.queryMany).mockImplementation((async (q: string) => (q.includes('FROM return_request_items') ? items : q.includes('FROM payments') ? payments : [])) as any)
  const gateway = (refund: ReturnType<typeof vi.fn>) => vi.mocked(razorpayLib.getRazorpayInstanceFor).mockResolvedValue({ instance: { payments: { refund } } } as any)
  const booked = (paymentId: string) => [expect.stringMatching(/UPDATE payments SET status = 'refunded'/), [expect.any(String), paymentId]] as const

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.queryMany).mockReset()
    vi.mocked(db.queryOne).mockReset()
    vi.mocked(db.query).mockReset()
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    vi.mocked(db.queryMany).mockResolvedValue([])
    tx = { query: vi.fn().mockResolvedValue({ rows: [{ id: 'new-order-id', order_number: 'RPL-ORD-001' }] }) }
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => fn(tx))
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(true as any)
  })

  it('gives back what the gateway holds, keeps the order paid and says what is still owed', async () => {
    // 1,000 paid by hand and a 200 top-up through Razorpay; all of it back, charge 100: 1,100 owed.
    const refund = vi.fn().mockResolvedValue({ id: 'rfnd_t' })
    gateway(refund)
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...RECEIVED, total_amount: '1200' }).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    rows([line()], [{ id: 'pmt-topup', transaction_id: 'pay_topup', amount: '200', gateway_response: '{}' }])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ newStatus: 'returned', refundFailed: false, refundedAmount: 200, stillOwed: 900, netRefund: 1100 })
    expect(refund).toHaveBeenCalledWith('pay_topup', { amount: 20000 })
    expect(db.query).toHaveBeenCalledWith(...booked('pmt-topup'))
    // Returned, but still paid: the rest is recorded as refunded another way.
    expect(sql(/UPDATE orders SET status = 'returned'/)[0][0]).not.toMatch(/payment_status/)
    expect(email.sendPaymentStatusUpdate).toHaveBeenCalledWith('test@example.com', 'Test User', 'ORD-001', 'order-123', 'refunded', 200)
    expect(releaseRefund).toHaveBeenCalledWith('order-123')
  })

  it('books each payment as its refund goes through, so a later refusal loses none of it', async () => {
    const refund = vi.fn().mockResolvedValueOnce({ id: 'rfnd_1' }).mockRejectedValueOnce({ statusCode: 400, error: { description: 'Refund window has passed' } })
    gateway(refund)
    vi.mocked(db.queryOne).mockResolvedValueOnce(RECEIVED).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    rows([], [
      { id: 'pmt-1', transaction_id: 'pay_initial', amount: '300', gateway_response: '{}' },
      { id: 'pmt-2', transaction_id: 'pay_topup', amount: '200', gateway_response: '{}' },
    ])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(await res.json()).toMatchObject({ refundFailed: false, refundedAmount: 300, stillOwed: 100, refundNote: 'Refund window has passed' })
    expect(db.query).toHaveBeenCalledWith(...booked('pmt-1'))
    expect(db.query).not.toHaveBeenCalledWith(...booked('pmt-2'))
    expect(email.sendPaymentStatusUpdate).toHaveBeenCalledWith('test@example.com', 'Test User', 'ORD-001', 'order-123', 'refunded', 300)
  })

  it('answers 409 and refunds nothing while another refund of the order is under way', async () => {
    const refund = vi.fn()
    gateway(refund)
    vi.mocked(claimRefund).mockResolvedValueOnce(null)
    vi.mocked(db.queryOne).mockResolvedValueOnce(RECEIVED).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    rows([], [{ id: 'pmt-1', transaction_id: 'pay_abc', amount: '500', gateway_response: '{}' }])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('refund_busy')
    expect(refund).not.toHaveBeenCalled()
    expect(db.withTransaction).not.toHaveBeenCalled()
    expect(releaseRefund).not.toHaveBeenCalled()
  })

  it('answers 409 when the return was processed meanwhile, and lets the order go', async () => {
    const refund = vi.fn()
    gateway(refund)
    vi.mocked(claimRefund).mockResolvedValueOnce({ status: 'returned', payment_status: 'refunded' })
    vi.mocked(db.queryOne).mockResolvedValueOnce(RECEIVED).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    rows([], [{ id: 'pmt-1', transaction_id: 'pay_abc', amount: '500', gateway_response: '{}' }])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('already_processed')
    expect(refund).not.toHaveBeenCalled()
    expect(releaseRefund).toHaveBeenCalledWith('order-123')
  })

  it('on an unpaid order, part coming back waits for the payment: 409, nothing changes', async () => {
    vi.mocked(db.queryOne)
      .mockImplementation((async (q: string) => (q.includes('AS all_back') ? { all_back: false } : null)) as any)
      .mockResolvedValueOnce({ ...RECEIVED, payment_status: 'unpaid', total_amount: '10000' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    rows([line({ refund_amount: '1000', unit_price: '1000' })])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'unpaid_part', amount: 900 })
    expect(db.withTransaction).not.toHaveBeenCalled()
    expect(orderStock.restoreOrderStock).not.toHaveBeenCalled()
    expect(claimRefund).not.toHaveBeenCalled()
  })

  it('on an unpaid order with everything back, closes the return with nothing owed', async () => {
    const refund = vi.fn()
    gateway(refund)
    vi.mocked(db.queryOne)
      .mockImplementation((async (q: string) => (q.includes('AS all_back') ? { all_back: true } : null)) as any)
      .mockResolvedValueOnce({ ...RECEIVED, payment_status: 'cod_pending', total_amount: '1200' })
      .mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    rows([line()])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ newStatus: 'returned', nothingPaid: true, refunded: false })
    expect(refund).not.toHaveBeenCalled()
    expect(claimRefund).not.toHaveBeenCalled()
    expect(email.sendReturnStatusEmail).toHaveBeenCalledWith('test@example.com', 'Test User', 'ORD-001', 'order-123', 'closed_unpaid')
    expect(orderStock.restoreOrderStock).toHaveBeenCalledWith('order-123', undefined, [{ orderItemId: 'oi-1', quantity: 1 }])
  })

  it('a paid return closed by hand sends no nothing-owed mail', async () => {
    vi.mocked(razorpayLib.isRazorpayEnabled).mockResolvedValue(false as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(RECEIVED).mockResolvedValueOnce(MOCK_RETURN_REQUEST)
    rows([line()])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(await res.json()).not.toHaveProperty('nothingPaid')
    expect(email.sendReturnStatusEmail).not.toHaveBeenCalled()
  })

  it('a replacement on an unpaid order goes out for nothing and the order goes back to delivered', async () => {
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...RECEIVED, payment_status: 'unpaid', total_amount: '1000' }).mockResolvedValueOnce({ ...MOCK_RETURN_REQUEST, type: 'replacement' })
    rows([line({ refund_amount: '1000', unit_price: '1000' })])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).newStatus).toBe('delivered')
    // Subtotal, discount, total: the bill stays on the order it replaces.
    expect(sql(/INSERT INTO orders/)[0][1]).toEqual(['order-123', 1000, 1000, 0])
    expect(sql(/UPDATE orders SET status = \$2/)[0][1]).toEqual(['order-123', 'delivered'])
  })

  it('writes what the discounts took as the replacement discount, so its lines add up', async () => {
    // 500 + 500 with a 100 coupon, both replaced: each line cost 450.
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...RECEIVED, total_amount: '900' }).mockResolvedValueOnce({ ...MOCK_RETURN_REQUEST, type: 'replacement' })
    rows([
      line({ order_item_id: 'oi-1', refund_amount: '450', unit_price: '500' }),
      line({ order_item_id: 'oi-2', refund_amount: '450', unit_price: '500', product_id: 'p2' }),
    ])
    const res = await POST(makeRequest({ action: 'process' }) as any, PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).newStatus).toBe('returned')
    expect(sql(/INSERT INTO orders/)[0][1]).toEqual(['order-123', 1000, 100, 900])
    expect(sql(/UPDATE orders SET status = \$2/)[0][1]).toEqual(['order-123', 'returned'])
    expect(orderStock.restoreOrderStock).toHaveBeenCalledWith('order-123', undefined, [{ orderItemId: 'oi-1', quantity: 1 }, { orderItemId: 'oi-2', quantity: 1 }])
  })

  it('a replacement without a discount keeps the totals it had', async () => {
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...RECEIVED, total_amount: '1000' }).mockResolvedValueOnce({ ...MOCK_RETURN_REQUEST, type: 'replacement' })
    rows([line({ refund_amount: '1000', unit_price: '1000' })])
    expect((await POST(makeRequest({ action: 'process' }) as any, PARAMS)).status).toBe(200)
    expect(sql(/INSERT INTO orders/)[0][1]).toEqual(['order-123', 1000, 0, 1000])
  })
})
