import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('@/lib/marketplace/order-guard', async orig => ({ ...(await orig<typeof import('@/lib/marketplace/order-guard')>()), marketplaceRefusalFor: vi.fn(async () => null) }))

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ resolveRequestTenant: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/payments/razorpay', () => ({ getRazorpayForPayment: vi.fn() }))
vi.mock('@/lib/payments/route-settlement', () => ({ applyRouteRefund: vi.fn(), applyRouteRefundFailed: vi.fn(async () => true) }))
vi.mock('@/lib/payments/stripe/refund', () => ({ refundStripePayment: vi.fn() }))
vi.mock('@/lib/payments/paypal/refund', () => ({ refundPaypalPayment: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/orders/[id]/refunds/[refundId]/retry/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { resolveRequestTenant, withTransaction } from '@/lib/shared/db'
import { getRazorpayForPayment } from '@/lib/payments/razorpay'
import { applyRouteRefund, applyRouteRefundFailed } from '@/lib/payments/route-settlement'
import { refundStripePayment } from '@/lib/payments/stripe/refund'
import { refundPaypalPayment } from '@/lib/payments/paypal/refund'

const admin = { adminId: 'a1', username: 'admin', role: 'admin', scopes: [] }
const call = () =>
  POST(new NextRequest('http://localhost/x', { method: 'POST' }), {
    params: Promise.resolve({ id: 'o1', refundId: 'r1' }),
  })
const failedRow = {
  id: 'r1',
  razorpay_refund_id: 'rfnd_old',
  razorpay_payment_id: 'pay_1',
  payment_id: 'p1',
  amount: '123.45',
  purpose: 'cancel',
  order_number: 'ORD-1',
}

// Runs the route's transaction callback against a scripted client.
function useClient(selectRows: unknown[], retries: string[] = []) {
  const client = {
    query: vi.fn(async (sql: string, _params?: unknown[]) => {
      if (/FROM payment_refunds r JOIN/.test(sql)) return { rows: selectRows }
      if (/retry_of = \$1/.test(sql)) return { rows: retries.map(status => ({ status })) }
      return { rows: [], rowCount: 1 }
    }),
  }
  vi.mocked(withTransaction).mockImplementation((async (fn: (c: unknown) => unknown) => fn(client)) as never)
  return client
}

describe('POST /api/admin/orders/[id]/refunds/[refundId]/retry', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(admin)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(resolveRequestTenant).mockResolvedValue({ tenantId: 't1' } as never)
    vi.mocked(applyRouteRefund).mockResolvedValue(undefined as never)
  })

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await call()).status).toBe(401)
  })

  it('returns 403 without orders:write', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await call()).status).toBe(403)
    expect(withTransaction).not.toHaveBeenCalled()
  })

  it('returns 404 when no failed refund matches', async () => {
    useClient([])
    expect((await call()).status).toBe(404)
    expect(getRazorpayForPayment).not.toHaveBeenCalled()
  })

  it('returns 409 when the refund was already retried', async () => {
    useClient([failedRow], ['pending'])
    expect((await call()).status).toBe(409)
    expect(getRazorpayForPayment).not.toHaveBeenCalled()
  })

  it('refunds the exact failed amount in paise and records the retry', async () => {
    const client = useClient([failedRow])
    const refund = vi.fn().mockResolvedValue({ id: 'rfnd_new', status: 'processed', speed_requested: 'normal' })
    vi.mocked(getRazorpayForPayment).mockResolvedValue({ payments: { refund } } as never)
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, refundId: 'rfnd_new', status: 'processed' })
    expect(getRazorpayForPayment).toHaveBeenCalledWith({ tenantId: 't1', paymentId: 'pay_1' })
    expect(refund).toHaveBeenCalledWith('pay_1', { amount: 12345, notes: { purpose: 'cancel', retry_of: 'rfnd_old' } })
    const insert = client.query.mock.calls.find(c => /INSERT INTO payment_refunds/.test(c[0] as string))!
    expect(insert[1]).toEqual(['rfnd_new', 'pay_1', 'p1', 'o1', 123.45, 'processed', 'normal', 'cancel', 'r1'])
    expect(applyRouteRefund).toHaveBeenCalledWith({
      tenantId: 't1',
      paymentId: 'pay_1',
      refundId: 'rfnd_new',
      refundPaise: 12345,
      orderRef: 'ORD-1',
    })
  })

  it("refunds a yen order in whole yen and records the retry in the order's currency", async () => {
    const client = useClient([{ ...failedRow, amount: '1500', currency: 'JPY' }])
    const refund = vi.fn().mockResolvedValue({ id: 'rfnd_jp', status: 'processed' })
    vi.mocked(getRazorpayForPayment).mockResolvedValue({ payments: { refund } } as never)
    expect((await call()).status).toBe(200)
    expect(refund).toHaveBeenCalledWith('pay_1', { amount: 1500, notes: { purpose: 'cancel', retry_of: 'rfnd_old' } })
    expect(applyRouteRefund).toHaveBeenCalledWith(expect.objectContaining({ refundPaise: 1500 }))
    const select = client.query.mock.calls.find(c => /FROM payment_refunds r JOIN/.test(c[0] as string))!
    expect(select[0]).toContain('o.currency')
    const insert = client.query.mock.calls.find(c => /INSERT INTO payment_refunds/.test(c[0] as string))!
    expect(insert[0]).toContain('SELECT o.currency FROM orders o WHERE o.id = $4')
  })

  it('records a non-processed retry as pending and survives a settlement error', async () => {
    const client = useClient([failedRow])
    vi.mocked(getRazorpayForPayment).mockResolvedValue({
      payments: { refund: vi.fn().mockResolvedValue({ id: 'rfnd_n', status: 'created' }) },
    } as never)
    vi.mocked(applyRouteRefund).mockRejectedValue(new Error('settle'))
    const res = await call()
    expect(res.status).toBe(200)
    const insert = client.query.mock.calls.find(c => /INSERT INTO payment_refunds/.test(c[0] as string))!
    expect((insert[1] as unknown[])[5]).toBe('pending')
  })

  it('retries a card payment on Stripe, never Razorpay, as a request Stripe has not seen', async () => {
    const paid = { payment_gateway: 'stripe', transaction_id: 'pi_1', gateway_response: { stripe_payment_intent: 'pi_1' }, payment_currency: 'EUR' }
    const client = useClient([{ ...failedRow, ...paid, razorpay_refund_id: 're_old', razorpay_payment_id: 'pi_1', currency: 'EUR' }])
    vi.mocked(refundStripePayment).mockResolvedValue({ id: 're_new', payment_id: 'pi_1', amount: 12345, status: 'processed', notes: { purpose: 'x' } })
    const res = await call()
    expect(await res.json()).toEqual({ success: true, refundId: 're_new', status: 'processed' })
    expect(getRazorpayForPayment).not.toHaveBeenCalled()
    const payment = { id: 'p1', transaction_id: 'pi_1', gateway_response: paid.gateway_response, currency: 'EUR' }
    expect(refundStripePayment).toHaveBeenCalledWith(payment, 12345, { purpose: 'cancel:retry:re_old:1', tenantId: 't1' })
    const insert = client.query.mock.calls.find(c => /INSERT INTO payment_refunds/.test(c[0] as string))!
    expect(insert[1]).toEqual(['re_new', 'pi_1', 'p1', 'o1', 123.45, 'processed', null, 'cancel', 'r1'])
    expect(applyRouteRefundFailed).toHaveBeenCalledWith(expect.objectContaining({ refundId: 're_old', refundPaise: 12345 }))
    expect(applyRouteRefund).toHaveBeenCalledWith(expect.objectContaining({ refundId: 're_new', refundPaise: 12345 }))
  })

  it('asks again under a new name when an earlier retry failed too', async () => {
    useClient([{ ...failedRow, payment_gateway: 'stripe', transaction_id: 'pi_1', gateway_response: {}, payment_currency: 'EUR', razorpay_refund_id: 're_old', currency: 'EUR' }], ['failed'])
    vi.mocked(refundStripePayment).mockResolvedValue({ id: 're_3', payment_id: 'pi_1', amount: 12345, status: 'processed', notes: { purpose: 'x' } })
    expect((await call()).status).toBe(200)
    expect(refundStripePayment).toHaveBeenCalledWith(expect.anything(), 12345, { purpose: 'cancel:retry:re_old:2', tenantId: 't1' })
  })

  it('retries a PayPal payment on PayPal and says when it fails again', async () => {
    const client = useClient([{ ...failedRow, payment_gateway: 'paypal', transaction_id: 'CAP1', gateway_response: {}, payment_currency: 'EUR', currency: 'EUR' }])
    vi.mocked(refundPaypalPayment).mockResolvedValue({ id: 'PP2', payment_id: 'CAP1', amount: 12345, status: 'failed', notes: { purpose: 'x' } })
    const res = await call()
    expect(res.status).toBe(502)
    expect((await res.json()).error).toContain('failed again')
    const insert = client.query.mock.calls.find(c => /INSERT INTO payment_refunds/.test(c[0] as string))!
    expect((insert[1] as unknown[])[5]).toBe('failed')
    expect(applyRouteRefund).not.toHaveBeenCalled()
  })

  it('returns 500 with the gateway description when Razorpay fails', async () => {
    useClient([failedRow])
    vi.mocked(getRazorpayForPayment).mockResolvedValue({
      payments: { refund: vi.fn().mockRejectedValue({ error: { description: 'Insufficient balance' } }) },
    } as never)
    const res = await call()
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('Insufficient balance')
    expect(applyRouteRefund).not.toHaveBeenCalled()
  })
})
