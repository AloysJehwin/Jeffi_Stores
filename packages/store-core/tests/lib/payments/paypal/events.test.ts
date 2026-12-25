import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/shared/auto-tasks', async importOriginal => ({ ...(await importOriginal<any>()), createAutoTask: vi.fn(async () => 'task1') }))
vi.mock('@/lib/payments/paypal/capture', async importOriginal => ({ ...(await importOriginal<any>()), settlePaypalOrder: vi.fn(), commitPaypalCapture: vi.fn() }))

import { handlePaypalEvent, captureIdOf } from '@/lib/payments/paypal/events'
import { settlePaypalOrder, commitPaypalCapture } from '@/lib/payments/paypal/capture'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { queryOne } from '@/lib/shared/db'

const account = { tenantId: 't1', creds: { clientId: 'cid', secret: 's', mode: 'sandbox' as const }, webhookId: 'WH-1', mode: 'sandbox' as const }
const ctx = { store: { tenantId: 't1', slug: 'berlin' }, account }
const ev = (event_type: string, resource: any) => ({ id: 'E1', event_type, resource })
const cap = (status: string, custom_id = 'jeffi:berlin') => ({ id: 'CAP1', status, custom_id, amount: { currency_code: 'EUR', value: '112.10' }, supplementary_data: { related_ids: { order_id: 'PPO1' } } })

describe('PayPal webhook events', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('captures an approved order this store made', async () => {
    vi.mocked(settlePaypalOrder).mockResolvedValue({ kind: 'committed', orderId: 'o1' })
    expect(await handlePaypalEvent(ev('CHECKOUT.ORDER.APPROVED', { id: 'PPO1', purchase_units: [{ custom_id: 'jeffi:berlin' }] }), ctx)).toBe('committed')
    expect(await handlePaypalEvent(ev('CHECKOUT.ORDER.APPROVED', { id: 'PPO2', purchase_units: [{ custom_id: 'jeffi:other' }] }), ctx)).toBe('ignored')
    expect(settlePaypalOrder).toHaveBeenCalledTimes(1)
  })

  it('a held capture made complete becomes its order', async () => {
    vi.mocked(commitPaypalCapture).mockResolvedValue({ kind: 'committed', orderId: 'o1' })
    expect(await handlePaypalEvent(ev('PAYMENT.CAPTURE.COMPLETED', cap('COMPLETED')), ctx)).toBe('committed')
    expect(vi.mocked(commitPaypalCapture).mock.calls[0][0]).toBe('PPO1')
    expect(await handlePaypalEvent(ev('PAYMENT.CAPTURE.PENDING', cap('PENDING')), ctx)).toBe('ignored')
  })

  it('a held capture PayPal refuses asks staff to reach out', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: 'i1', user_id: 'u1', amount_paise: 11210, currency: 'EUR' })
    expect(await handlePaypalEvent(ev('PAYMENT.CAPTURE.DENIED', cap('DECLINED')), ctx)).toBe('failed')
    expect(createAutoTask).toHaveBeenCalledWith(expect.objectContaining({ sourceKind: 'contact_failed_payment', userId: 'u1' }))
  })

  it('reversals and disputes become a staff task', async () => {
    vi.mocked(queryOne).mockResolvedValue({ order_id: 'o1', user_id: 'u1', order_number: 'N1' })
    const refund = { id: 'RF1', links: [{ rel: 'up', href: 'https://api.sandbox.paypal.com/v2/payments/captures/CAP1' }] }
    expect(captureIdOf(refund)).toBe('CAP1')
    expect(await handlePaypalEvent(ev('PAYMENT.CAPTURE.REVERSED', refund), ctx)).toBe('needs_action')
    expect(await handlePaypalEvent(ev('CUSTOMER.DISPUTE.CREATED', { dispute_id: 'PP-D-1' }), ctx)).toBe('needs_action')
    expect(vi.mocked(createAutoTask).mock.calls.map(c => c[0].sourceKind)).toEqual(['respond_dispute', 'respond_dispute'])
    expect(vi.mocked(createAutoTask).mock.calls[0][0]).toMatchObject({ orderId: 'o1', priority: 'urgent' })
  })

  it('answers types it does not use without acting', async () => {
    expect(await handlePaypalEvent(ev('BILLING.SUBSCRIPTION.CREATED', {}), ctx)).toBe('ignored')
  })
})
