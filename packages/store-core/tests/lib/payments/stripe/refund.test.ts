import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(async () => ({ rows: [] })), queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getBusinessValues: vi.fn(async () => ({ returnStandardCharge: 0 })) }))
vi.mock('@/lib/payments/razorpay', () => ({ getRazorpayForPayment: vi.fn() }))
vi.mock('@/lib/payments/route-settlement', () => ({ applyRouteRefund: vi.fn(async () => ({ status: 'own', reversedPaise: 0, unrecoveredPaise: 0 })) }))
vi.mock('@/lib/payments/refund-records', () => ({ recordRefund: vi.fn(async () => {}) }))
vi.mock('@/lib/google-ads/conversions/queue', () => ({ queueAdsConversion: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn(async () => {}) }))
vi.mock('@/lib/integrations/owner', () => ({ credentialOwnerId: vi.fn(async () => 't1') }))
vi.mock('@/lib/payments/stripe/account', () => ({ stripeAccountFor: vi.fn() }))
vi.mock('@/lib/payments/stripe/client', () => ({ createRefund: vi.fn() }))
vi.mock('@/lib/payments/refund', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/payments/refund')>()),
  recordExternalRefund: vi.fn(async () => {}),
}))

import { refundAcrossPayments, recordExternalRefund } from '@/lib/payments/refund'
import { onStripeRefund } from '@/lib/payments/stripe/refund'
import { stripeAccountFor } from '@/lib/payments/stripe/account'
import { createRefund } from '@/lib/payments/stripe/client'
import { recordRefund } from '@/lib/payments/refund-records'
import { applyRouteRefund } from '@/lib/payments/route-settlement'
import { getRazorpayForPayment } from '@/lib/payments/razorpay'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { query, queryMany, queryOne } from '@/lib/shared/db'

const account = { tenantId: 't1', key: 'rk_test_onlyfortests00', webhookSecret: 'whsec_testonlysecret0000', mode: 'test' }
const yenPayment = { id: 'p1', transaction_id: 'pi_1', amount: '3300', currency: 'JPY', payment_gateway: 'stripe', gateway_response: { stripe_payment_intent: 'pi_1' } }

describe('refundAcrossPayments with a Stripe payment', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(stripeAccountFor).mockResolvedValue(account as any)
    vi.mocked(createRefund).mockResolvedValue({ id: 're_1', amount: 1000, currency: 'jpy', payment_intent: 'pi_1', status: 'succeeded', metadata: { jeffi_purpose: 'refund' } })
  })

  it('refunds on the store\'s own account in yen, never Razorpay, and records it in the payment\'s currency', async () => {
    vi.mocked(queryMany).mockResolvedValue([yenPayment] as any)
    const r = await refundAcrossPayments({ orderId: 'o1', amount: 1000, orderRef: 'B-1', purpose: 'refund', tenantId: 't1' })
    expect(r.refunded).toBe(1000)
    expect(getRazorpayForPayment).not.toHaveBeenCalled()
    const [key, input, idem] = vi.mocked(createRefund).mock.calls[0]
    expect(key).toBe(account.key)
    expect(input).toEqual({ paymentIntent: 'pi_1', amountMinor: 1000, metadata: { jeffi_purpose: 'refund' } })
    expect(idem).toMatch(/^jeffi-rf-[0-9a-f]{40}$/)
    expect(vi.mocked(recordRefund).mock.calls[0][0]).toMatchObject({ amount: 1000, refund: { id: 're_1', status: 'processed' } })
    expect(vi.mocked(applyRouteRefund).mock.calls[0][0]).toMatchObject({ refundId: 're_1', refundPaise: 100000 })
  })

  it('the same refund asked twice uses the same idempotency key', async () => {
    vi.mocked(queryMany).mockResolvedValue([yenPayment] as any)
    await refundAcrossPayments({ orderId: 'o1', amount: 1000, orderRef: 'B-1', purpose: 'refund', tenantId: 't1' })
    await refundAcrossPayments({ orderId: 'o1', amount: 1000, orderRef: 'B-1', purpose: 'refund', tenantId: 't1' })
    const keys = vi.mocked(createRefund).mock.calls.map(c => c[2])
    expect(keys[0]).toBe(keys[1])
  })

  it('says to refund in the dashboard when Stripe is no longer connected', async () => {
    vi.mocked(stripeAccountFor).mockResolvedValue(null)
    vi.mocked(queryMany).mockResolvedValue([yenPayment] as any)
    await expect(refundAcrossPayments({ orderId: 'o1', amount: 1000, orderRef: 'B-1', purpose: 'refund', tenantId: 't1' })).rejects.toThrow(/Stripe dashboard/)
    expect(createRefund).not.toHaveBeenCalled()
  })
})

describe('onStripeRefund', () => {
  const store = { tenantId: 't1', slug: 'tokyo' }
  const pay = { id: 'p1', order_id: 'o1', amount: '3300', gateway_response: {}, currency: 'JPY', order_number: 'T-1' }
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('records a dashboard refund once, as stripe_dashboard, in the payment\'s currency', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(pay as any)
    const r = await onStripeRefund('refund.created', { id: 're_9', amount: 3300, currency: 'jpy', payment_intent: 'pi_1', status: 'succeeded', metadata: {} }, store)
    expect(r).toBe('recorded')
    expect(vi.mocked(recordExternalRefund).mock.calls[0][0]).toMatchObject({
      orderId: 'o1',
      amount: 3300,
      full: true,
      refund: { method: 'stripe_dashboard', reference: 're_9', note: null },
      transactionId: 'pi_1',
    })
    expect(vi.mocked(query).mock.calls.some(c => String(c[0]).includes("payment_status = 'refunded'"))).toBe(true)

    vi.mocked(queryOne).mockResolvedValueOnce({ ...pay, gateway_response: { external_refund: { reference: 're_9' } } } as any)
    expect(await onStripeRefund('refund.updated', { id: 're_9', amount: 3300, currency: 'jpy', payment_intent: 'pi_1', status: 'succeeded', metadata: {} }, store)).toBe('duplicate')
    expect(recordExternalRefund).toHaveBeenCalledTimes(1)
  })

  it('a failed refund of our own asks staff to pay another way', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ order_id: 'o1', prev: 'pending' } as any).mockResolvedValueOnce({ user_id: 'u1', order_number: 'T-1' } as any)
    const r = await onStripeRefund('refund.failed', { id: 're_1', amount: 1000, currency: 'jpy', payment_intent: 'pi_1', status: 'failed', metadata: { jeffi_purpose: 'refund' }, failure_reason: 'expired_or_canceled_card' }, store)
    expect(r).toBe('failed')
    expect(createAutoTask).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', sourceKind: 'retry_failed_refund' }))
    expect(recordExternalRefund).not.toHaveBeenCalled()
  })
})
