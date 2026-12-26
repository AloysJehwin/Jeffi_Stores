import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(async () => ({ rows: [] })), queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', async importOriginal => ({ ...(await importOriginal<any>()), getBusinessValues: vi.fn(async () => ({ returnStandardCharge: 0 })) }))
vi.mock('@/lib/payments/razorpay', async importOriginal => ({ ...(await importOriginal<any>()), getRazorpayForPayment: vi.fn() }))
vi.mock('@/lib/payments/route-settlement', async importOriginal => ({ ...(await importOriginal<any>()), applyRouteRefund: vi.fn(async () => ({ status: 'own', reversedPaise: 0, unrecoveredPaise: 0 })) }))
vi.mock('@/lib/payments/refund-records', async importOriginal => ({ ...(await importOriginal<any>()), recordRefund: vi.fn(async () => {}) }))
vi.mock('@/lib/google-ads/conversions/queue', async importOriginal => ({ ...(await importOriginal<any>()), queueAdsConversion: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/auto-tasks', async importOriginal => ({ ...(await importOriginal<any>()), createAutoTask: vi.fn(async () => {}) }))
vi.mock('@/lib/integrations/owner', async importOriginal => ({ ...(await importOriginal<any>()), credentialOwnerId: vi.fn(async () => 't1') }))
vi.mock('@/lib/payments/paypal/account', () => ({ paypalAccountFor: vi.fn() }))
vi.mock('@/lib/payments/paypal/client', async importOriginal => ({ ...(await importOriginal<any>()), refundPaypalCapture: vi.fn() }))
vi.mock('@/lib/payments/refund', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/payments/refund')>()),
  recordExternalRefund: vi.fn(async () => {}),
}))

import { refundAcrossPayments, recordExternalRefund } from '@/lib/payments/refund'
import { onPaypalRefund } from '@/lib/payments/paypal/refund'
import { paypalAccountFor } from '@/lib/payments/paypal/account'
import { refundPaypalCapture } from '@/lib/payments/paypal/client'
import { recordRefund } from '@/lib/payments/refund-records'
import { applyRouteRefund } from '@/lib/payments/route-settlement'
import { getRazorpayForPayment } from '@/lib/payments/razorpay'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { WEBHOOK_ONLY_METHODS } from '@/lib/payments/external-refund'

const account = { tenantId: 't1', creds: { clientId: 'cid', secret: 's', mode: 'sandbox' }, webhookId: 'WH-1', mode: 'sandbox' }
const payment = (currency: string, amount: string) => ({ id: 'p1', transaction_id: 'CAP1', amount, currency, payment_gateway: 'paypal', gateway_response: { paypal_capture_id: 'CAP1', currency } })
const up = { rel: 'up', href: 'https://api.sandbox.paypal.com/v2/payments/captures/CAP1' }

describe('refundAcrossPayments with a PayPal payment', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(paypalAccountFor).mockResolvedValue(account as any)
    vi.mocked(refundPaypalCapture).mockResolvedValue({ id: 'RF1', status: 'COMPLETED' } as any)
  })

  it('refunds euros on the store\'s own account, never Razorpay, and records them in the payment\'s currency', async () => {
    vi.mocked(queryMany).mockResolvedValue([payment('EUR', '112.10')] as any)
    const r = await refundAcrossPayments({ orderId: 'o1', amount: 20.5, orderRef: 'B-1', purpose: 'refund', tenantId: 't1' })
    expect(r.refunded).toBe(20.5)
    expect(getRazorpayForPayment).not.toHaveBeenCalled()
    const [creds, captureId, amount, customId, requestId] = vi.mocked(refundPaypalCapture).mock.calls[0]
    expect(creds).toEqual(account.creds)
    expect(captureId).toBe('CAP1')
    expect(amount).toEqual({ currency_code: 'EUR', value: '20.50' })
    expect(customId).toBe('jeffi-rf:refund')
    expect(requestId).toMatch(/^jeffi-rf-[0-9a-f]{40}$/)
    expect(vi.mocked(recordRefund).mock.calls[0][0]).toMatchObject({ amount: 20.5, refund: { id: 'RF1', status: 'processed' } })
    expect(vi.mocked(applyRouteRefund).mock.calls[0][0]).toMatchObject({ refundId: 'RF1', refundPaise: 2050 })
  })

  it('refunds forint whole, and refuses a forint refund PayPal could not take whole', async () => {
    vi.mocked(queryMany).mockResolvedValue([payment('HUF', '5000')] as any)
    await refundAcrossPayments({ orderId: 'o1', amount: 1000, orderRef: 'B-1', purpose: 'refund', tenantId: 't1' })
    expect(vi.mocked(refundPaypalCapture).mock.calls[0][2]).toEqual({ currency_code: 'HUF', value: '1000' })
    await expect(refundAcrossPayments({ orderId: 'o1', amount: 10.5, orderRef: 'B-1', purpose: 'refund', tenantId: 't1' })).rejects.toThrow(/whole amounts/)
  })

  it('says to refund on PayPal when the account is no longer connected', async () => {
    vi.mocked(paypalAccountFor).mockResolvedValue(null)
    vi.mocked(queryMany).mockResolvedValue([payment('EUR', '112.10')] as any)
    await expect(refundAcrossPayments({ orderId: 'o1', amount: 10, orderRef: 'B-1', purpose: 'refund', tenantId: 't1' })).rejects.toThrow(/Refund this payment on PayPal/)
    expect(refundPaypalCapture).not.toHaveBeenCalled()
  })
})

describe('onPaypalRefund', () => {
  const store = { tenantId: 't1', slug: 'budapest' }
  const pay = { id: 'p1', order_id: 'o1', amount: '5000', gateway_response: {}, currency: 'HUF', order_number: 'H-1' }
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('records a refund made on PayPal once, as paypal_dashboard, a method no picker offers', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(pay as any)
    const refund = { id: 'RF9', status: 'COMPLETED' as const, amount: { currency_code: 'HUF', value: '5000' }, links: [up] }
    expect(await onPaypalRefund('PAYMENT.CAPTURE.REFUNDED', refund, store)).toBe('recorded')
    expect(vi.mocked(queryOne).mock.calls[0][1]).toEqual(['CAP1', 'paypal'])
    expect(vi.mocked(recordExternalRefund).mock.calls[0][0]).toMatchObject({ orderId: 'o1', amount: 5000, full: true, refund: { method: 'paypal_dashboard', reference: 'RF9', note: null }, transactionId: 'CAP1' })
    expect(vi.mocked(query).mock.calls.some(c => String(c[0]).includes("payment_status = 'refunded'"))).toBe(true)
    vi.mocked(queryOne).mockResolvedValueOnce({ ...pay, gateway_response: { external_refund: { reference: 'RF9' } } } as any)
    expect(await onPaypalRefund('PAYMENT.CAPTURE.REFUNDED', refund, store)).toBe('duplicate')
    expect(recordExternalRefund).toHaveBeenCalledTimes(1)
    expect(WEBHOOK_ONLY_METHODS).toContain('paypal_dashboard')
  })

  it('a failed refund of our own asks staff to pay another way', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ order_id: 'o1', prev: 'pending' } as any).mockResolvedValueOnce({ user_id: 'u1', order_number: 'H-1' } as any)
    expect(await onPaypalRefund('PAYMENT.REFUND.FAILED', { id: 'RF1', status: 'FAILED', custom_id: 'jeffi-rf:refund', links: [up] }, store)).toBe('failed')
    expect(createAutoTask).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', sourceKind: 'retry_failed_refund' }))
    expect(recordExternalRefund).not.toHaveBeenCalled()
  })
})
