import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn() }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn(async () => {}) }))
vi.mock('@/lib/payments/route-settlement', () => ({ recordCapturedPayment: vi.fn(async () => 'own') }))
vi.mock('@/lib/payments/capture', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/payments/capture')>()),
  commitDraftFromCapture: vi.fn(async () => ({ status: 'committed', order: { id: 'o1', order_number: 'B-1', total_amount: '112.10' } })),
}))

import { handleStripeEvent } from '@/lib/payments/stripe/events'
import { commitDraftFromCapture } from '@/lib/payments/capture'
import { recordCapturedPayment } from '@/lib/payments/route-settlement'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { queryOne } from '@/lib/shared/db'

const store = { tenantId: 't1', slug: 'berlin' }
const account = { tenantId: 't1', key: 'rk_test_onlyfortests00', webhookSecret: 'whsec_testonlysecret0000', mode: 'test' as const }
const session = (over: Record<string, unknown> = {}) => ({
  id: 'cs_test_1',
  payment_status: 'paid',
  amount_total: 11210,
  currency: 'eur',
  payment_intent: 'pi_1',
  metadata: { jeffi_kind: 'order_draft', jeffi_store: 'berlin' },
  livemode: false,
  ...over,
})
const event = (type: string, obj: object, livemode = false) => ({ id: 'evt_1', type, livemode, data: { object: obj } })

describe('handleStripeEvent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('makes the order from a paid session, in its currency, and books it as the store\'s own money', async () => {
    expect(await handleStripeEvent(event('checkout.session.completed', session()), { store, account })).toBe('committed')
    const [id, payment, , opts] = vi.mocked(commitDraftFromCapture).mock.calls[0] as any[]
    expect(id).toBe('cs_test_1')
    expect(payment).toEqual({ id: 'pi_1', amount: 11210, currency: 'EUR' })
    expect(opts).toMatchObject({ via: 'Stripe', ignoreDraftExpiry: true, gw: { gateway: 'stripe', method: 'card', label: 'Stripe' } })
    expect(opts.gw.gatewayResponse).toMatchObject({ stripe_checkout_session: 'cs_test_1', stripe_payment_intent: 'pi_1' })
    await opts.gw.book({ store, paymentId: 'pi_1', totalAmountInr: 112.1, orderId: 'o1', orderRef: 'B-1' })
    expect(recordCapturedPayment).toHaveBeenCalledWith(expect.objectContaining({ collectedOn: 'own', gateway: 'stripe_own', currency: 'EUR', grossInr: 112.1 }))
  })

  it('waits for a delayed method, then makes the order when it succeeds', async () => {
    expect(await handleStripeEvent(event('checkout.session.completed', session({ payment_status: 'unpaid' })), { store, account })).toBe('pending')
    expect(commitDraftFromCapture).not.toHaveBeenCalled()
    expect(await handleStripeEvent(event('checkout.session.async_payment_succeeded', session()), { store, account })).toBe('committed')
  })

  it('passes a mismatch on as a staff task and marks nothing paid', async () => {
    vi.mocked(commitDraftFromCapture).mockResolvedValueOnce({ status: 'needs_action', reason: 'Payment amount mismatch' })
    expect(await handleStripeEvent(event('checkout.session.completed', session({ amount_total: 1 })), { store, account })).toBe('needs_action')
  })

  it('ignores live events on a test account, other sessions and types it does not use', async () => {
    expect(await handleStripeEvent(event('checkout.session.completed', session(), true), { store, account })).toBe('ignored')
    expect(await handleStripeEvent(event('checkout.session.completed', session({ metadata: {} })), { store, account })).toBe('ignored')
    expect(await handleStripeEvent(event('checkout.session.expired', session()), { store, account })).toBe('ignored')
    expect(await handleStripeEvent(event('customer.created', {}), { store, account })).toBe('ignored')
    expect(commitDraftFromCapture).not.toHaveBeenCalled()
  })

  it('asks staff to reach out when a delayed payment fails', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: 'i1', user_id: 'u1', amount_paise: 11210, currency: 'EUR' })
    expect(await handleStripeEvent(event('checkout.session.async_payment_failed', session()), { store, account })).toBe('failed')
    expect(createAutoTask).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', sourceKind: 'contact_failed_payment' }))
    expect(commitDraftFromCapture).not.toHaveBeenCalled()
  })
})
