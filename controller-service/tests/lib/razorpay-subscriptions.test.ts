/**
 * Tests for src/lib/payments/razorpay-subscriptions.ts: workspace billing on Razorpay Subscriptions. One combined
 * plan per cycle amount, keyed by key mode (test/live) and period; replacements keep the billing date with start_at
 * and collect proration as an upfront add-on.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import crypto from 'crypto'

const rz = {
  plans: { create: vi.fn(), fetch: vi.fn() },
  subscriptions: { create: vi.fn(), fetch: vi.fn(), cancel: vi.fn(), update: vi.fn(), createAddon: vi.fn() },
  addons: { fetch: vi.fn(), delete: vi.fn() },
  payments: { refund: vi.fn() },
  invoices: { all: vi.fn() },
}
vi.mock('@/lib/payments/razorpay', () => ({ getCentralRazorpay: async () => rz }))

// The central account: its key prefix decides test or live, its webhook secret verifies webhooks.
const central = vi.hoisted(() => ({ account: null as null | { key_id: string; key_secret: string; webhook_secret?: string } }))
vi.mock('@/lib/integrations/central', () => ({ centralRazorpay: async () => central.account }))

const db = vi.hoisted(() => {
  const stored: Record<string, string> = {}
  const query = async (sql: string, params: any[] = []) => {
    if (sql.includes('INSERT INTO platform_infra')) {
      Object.assign(stored, JSON.parse(params[1]))
      return { rows: [] }
    }
    if (sql.includes('FROM platform_infra')) return { rows: Object.keys(stored).length ? [{ value: JSON.stringify(stored) }] : [] }
    return { rows: [] }
  }
  return { stored, query }
})
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: db.query }) }))

const env = { period: process.env.BILLING_TEST_PERIOD }
beforeEach(() => {
  vi.clearAllMocks()
  vi.resetModules()
  for (const k of Object.keys(db.stored)) delete db.stored[k]
  central.account = { key_id: 'rzp_test_abc', key_secret: 's', webhook_secret: 'test-webhook-secret' }
  delete process.env.BILLING_TEST_PERIOD
})
afterEach(() => {
  if (env.period === undefined) delete process.env.BILLING_TEST_PERIOD
  else process.env.BILLING_TEST_PERIOD = env.period
})

const subOpts = { interval: 'monthly' as const, amountPaise: 299900, ownerEmail: 'o@acme.in', notes: { tenant_id: 't-1', billing: '1' } }

describe('subscriptionPaise', () => {
  it('is the monthly price in paise, ten months for yearly', async () => {
    const { subscriptionPaise } = await import('@controller/lib/payments/razorpay-subscriptions')
    expect(subscriptionPaise(2999, 'monthly')).toBe(299900)
    expect(subscriptionPaise(2999, 'yearly')).toBe(2999000)
  })
})

describe('razorpayMode', () => {
  it('is test for rzp_test_ keys and live otherwise', async () => {
    const { razorpayMode } = await import('@controller/lib/payments/razorpay-subscriptions')
    expect(razorpayMode('rzp_test_x')).toBe('test')
    expect(razorpayMode('rzp_live_x')).toBe('live')
    expect(razorpayMode(undefined)).toBe('live')
  })
})

describe('ensureCombinedPlan', () => {
  it('creates one plan per mode, period and amount and caches it in platform_infra', async () => {
    rz.plans.create.mockResolvedValue({ id: 'plan_1' })
    const { ensureCombinedPlan, combinedPlanKey } = await import('@controller/lib/payments/razorpay-subscriptions')
    expect(await ensureCombinedPlan('monthly', 40000)).toBe('plan_1')
    expect(await ensureCombinedPlan('monthly', 40000)).toBe('plan_1')
    expect(rz.plans.create).toHaveBeenCalledTimes(1)
    const arg = rz.plans.create.mock.calls[0][0]
    expect(arg).toMatchObject({ period: 'monthly', interval: 1, item: { amount: 40000, currency: 'INR' } })
    expect(db.stored[combinedPlanKey('test', 'monthly', 40000)]).toBe('plan_1')
  })

  it('never reuses a test plan with live keys', async () => {
    rz.plans.create.mockResolvedValueOnce({ id: 'plan_test' }).mockResolvedValueOnce({ id: 'plan_live' })
    const mod = await import('@controller/lib/payments/razorpay-subscriptions')
    expect(await mod.ensureCombinedPlan('monthly', 40000)).toBe('plan_test')
    central.account = { key_id: 'rzp_live_abc', key_secret: 's' }
    expect(await mod.ensureCombinedPlan('monthly', 40000)).toBe('plan_live')
    expect(Object.keys(db.stored).sort()).toEqual(['combo:live:monthly:40000', 'combo:test:monthly:40000'])
  })

  it('reads a stored plan id after a restart', async () => {
    db.stored['combo:test:yearly:400000'] = 'plan_stored'
    const { ensureCombinedPlan } = await import('@controller/lib/payments/razorpay-subscriptions')
    expect(await ensureCombinedPlan('yearly', 400000)).toBe('plan_stored')
    expect(rz.plans.create).not.toHaveBeenCalled()
  })

  it('makes test plans weekly under BILLING_TEST_PERIOD=weekly, never live ones', async () => {
    rz.plans.create.mockResolvedValue({ id: 'plan_w' })
    process.env.BILLING_TEST_PERIOD = 'weekly'
    const mod = await import('@controller/lib/payments/razorpay-subscriptions')
    await mod.ensureCombinedPlan('monthly', 20000)
    expect(rz.plans.create.mock.calls[0][0].period).toBe('weekly')
    central.account = { key_id: 'rzp_live_abc', key_secret: 's' }
    await mod.ensureCombinedPlan('monthly', 20000)
    expect(rz.plans.create.mock.calls[1][0].period).toBe('monthly')
  })

  it('keeps a plan per currency: rupee keys as before, others with their code, the price shown in it', async () => {
    rz.plans.create.mockResolvedValueOnce({ id: 'plan_inr' }).mockResolvedValueOnce({ id: 'plan_usd' })
    const { ensureCombinedPlan, combinedPlanKey } = await import('@controller/lib/payments/razorpay-subscriptions')
    expect(await ensureCombinedPlan('monthly', 4698)).toBe('plan_inr')
    expect(await ensureCombinedPlan('monthly', 4698, 'USD')).toBe('plan_usd')
    expect(combinedPlanKey('test', 'monthly', 4698)).toBe('combo:test:monthly:4698')
    expect(db.stored['combo:test:monthly:USD:4698']).toBe('plan_usd')
    const usd = rz.plans.create.mock.calls[1][0]
    expect(usd.item).toMatchObject({ name: 'Jeffi Commerce, Monthly USD 46.98', amount: 4698, currency: 'USD' })
    expect(usd.notes).toMatchObject({ currency: 'USD' })
    expect(rz.plans.create.mock.calls[0][0].notes.currency).toBeUndefined()
  })

  it('rejects a non-positive amount', async () => {
    const { ensureCombinedPlan } = await import('@controller/lib/payments/razorpay-subscriptions')
    await expect(ensureCombinedPlan('monthly', 0)).rejects.toThrow(/positive/)
  })
})

describe('createBillingSubscription', () => {
  it('creates a subscription with the pre-debit notice and no start_at or add-ons by default', async () => {
    rz.plans.create.mockResolvedValue({ id: 'plan_1' })
    rz.subscriptions.create.mockResolvedValue({ id: 'sub_1', short_url: 'https://rzp.io/i/x' })
    const { createBillingSubscription } = await import('@controller/lib/payments/razorpay-subscriptions')
    const out = await createBillingSubscription(subOpts)
    expect(out).toEqual({ subscriptionId: 'sub_1', shortUrl: 'https://rzp.io/i/x', planId: 'plan_1' })
    const arg = rz.subscriptions.create.mock.calls[0][0]
    expect(arg).toMatchObject({ plan_id: 'plan_1', quantity: 1, customer_notify: 1, total_count: 120, notes: subOpts.notes })
    expect(arg.start_at).toBeUndefined()
    expect(arg.addons).toBeUndefined()
  })

  it('keeps the billing date with start_at and collects proration as a positive upfront add-on', async () => {
    rz.plans.create.mockResolvedValue({ id: 'plan_1' })
    rz.subscriptions.create.mockResolvedValue({ id: 'sub_2', short_url: '' })
    const { createBillingSubscription } = await import('@controller/lib/payments/razorpay-subscriptions')
    await createBillingSubscription({ ...subOpts, startAt: 1_900_000_000.7, upfrontPaise: 12345.4, upfrontLabel: 'Rest of cycle' })
    const arg = rz.subscriptions.create.mock.calls[0][0]
    expect(arg.start_at).toBe(1_900_000_000)
    expect(arg.addons).toEqual([{ item: { name: 'Rest of cycle', amount: 12345, currency: 'INR' } }])
  })

  it("collects the upfront add-on in the subscription's currency", async () => {
    rz.plans.create.mockResolvedValue({ id: 'plan_eur' })
    rz.subscriptions.create.mockResolvedValue({ id: 'sub_eur' })
    const { createBillingSubscription } = await import('@controller/lib/payments/razorpay-subscriptions')
    await createBillingSubscription({ ...subOpts, amountPaise: 3999, currency: 'EUR', upfrontPaise: 1200 })
    expect(rz.plans.create.mock.calls[0][0].item.currency).toBe('EUR')
    expect(rz.subscriptions.create.mock.calls[0][0].addons).toEqual([{ item: { name: 'Rest of this billing cycle', amount: 1200, currency: 'EUR' } }])
  })

  it('caps a yearly subscription at ten cycles', async () => {
    rz.plans.create.mockResolvedValue({ id: 'plan_y' })
    rz.subscriptions.create.mockResolvedValue({ id: 'sub_y' })
    const { createBillingSubscription } = await import('@controller/lib/payments/razorpay-subscriptions')
    await createBillingSubscription({ ...subOpts, interval: 'yearly', amountPaise: 2999000 })
    expect(rz.subscriptions.create.mock.calls[0][0].total_count).toBe(10)
  })
})

describe('one-time add-ons, refunds and invoices', () => {
  it('adds a one-time add-on to a subscription', async () => {
    rz.subscriptions.createAddon.mockResolvedValue({ id: 'ao_1' })
    const { addSubscriptionAddon } = await import('@controller/lib/payments/razorpay-subscriptions')
    expect(await addSubscriptionAddon('sub_1', { name: 'Domain renewal', amountPaise: 99900.2 })).toBe('ao_1')
    expect(rz.subscriptions.createAddon).toHaveBeenCalledWith('sub_1', {
      item: { name: 'Domain renewal', amount: 99900, currency: 'INR', description: 'Domain renewal' },
      quantity: 1,
    })
  })

  it('reads whether an add-on was billed, null when unknown', async () => {
    rz.addons.fetch.mockResolvedValueOnce({ id: 'ao_1', invoice_id: 'inv_1' }).mockRejectedValueOnce(new Error('404'))
    const { fetchAddon } = await import('@controller/lib/payments/razorpay-subscriptions')
    expect(await fetchAddon('ao_1')).toEqual({ id: 'ao_1', invoice_id: 'inv_1' })
    expect(await fetchAddon('ao_2')).toBeNull()
  })

  it('refunds part of a payment', async () => {
    rz.payments.refund.mockResolvedValue({ id: 'rfnd_1' })
    const { refundPayment } = await import('@controller/lib/payments/razorpay-subscriptions')
    expect(await refundPayment('pay_1', 20000, { reason: 'x' })).toBe('rfnd_1')
    expect(rz.payments.refund).toHaveBeenCalledWith('pay_1', { amount: 20000, speed: 'normal', notes: { reason: 'x' } })
  })

  it('lists a subscription invoices', async () => {
    rz.invoices.all.mockResolvedValue({ items: [{ id: 'inv_1', payment_id: 'pay_1', status: 'paid', amount_paid: 40000, paid_at: 1 }] })
    const { listSubscriptionInvoices } = await import('@controller/lib/payments/razorpay-subscriptions')
    expect(await listSubscriptionInvoices('sub_1')).toEqual([{ id: 'inv_1', payment_id: 'pay_1', status: 'paid', amount: 40000, paid_at: 1 }])
    expect(rz.invoices.all).toHaveBeenCalledWith({ subscription_id: 'sub_1', count: 10 })
  })
})

describe('cancelSubscription', () => {
  it('defaults to cancel-at-cycle-end', async () => {
    rz.subscriptions.cancel.mockResolvedValue({ status: 'active', current_end: 1700000000 })
    const { cancelSubscription } = await import('@controller/lib/payments/razorpay-subscriptions')
    const out = await cancelSubscription('sub_1')
    // The SDK's second argument is a boolean (true sends cancel_at_cycle_end=1).
    expect(rz.subscriptions.cancel).toHaveBeenCalledWith('sub_1', true)
    expect(out).toEqual({ status: 'active', endsAt: 1700000000 })
  })

  it('cancels immediately when cancelAtCycleEnd:false', async () => {
    rz.subscriptions.cancel.mockResolvedValue({ status: 'cancelled', ended_at: 1699999999 })
    const { cancelSubscription } = await import('@controller/lib/payments/razorpay-subscriptions')
    const out = await cancelSubscription('sub_1', { cancelAtCycleEnd: false })
    expect(rz.subscriptions.cancel).toHaveBeenCalledWith('sub_1', false)
    expect(out).toEqual({ status: 'cancelled', endsAt: 1699999999 })
  })

  it('cancels at once when Razorpay refuses a cycle-end cancel before any cycle has started', async () => {
    rz.subscriptions.cancel
      .mockRejectedValueOnce({ statusCode: 400, error: { code: 'BAD_REQUEST_ERROR', description: 'Subscription cannot be cancelled since no billing cycle is going on' } })
      .mockResolvedValueOnce({ status: 'cancelled', ended_at: 1699999999 })
    const { cancelSubscription } = await import('@controller/lib/payments/razorpay-subscriptions')
    const out = await cancelSubscription('sub_1')
    expect(rz.subscriptions.cancel.mock.calls).toEqual([['sub_1', true], ['sub_1', false]])
    expect(out).toEqual({ status: 'cancelled', endsAt: 1699999999 })
  })

  it('rethrows any other refusal', async () => {
    rz.subscriptions.cancel.mockRejectedValueOnce({ statusCode: 400, error: { description: 'The id provided does not exist' } })
    const { cancelSubscription } = await import('@controller/lib/payments/razorpay-subscriptions')
    await expect(cancelSubscription('sub_1')).rejects.toMatchObject({ statusCode: 400 })
    expect(rz.subscriptions.cancel).toHaveBeenCalledTimes(1)
  })

  it('falls back to cancelled status + null endsAt when Razorpay returns nothing useful', async () => {
    rz.subscriptions.cancel.mockResolvedValue({})
    const { cancelSubscription } = await import('@controller/lib/payments/razorpay-subscriptions')
    const out = await cancelSubscription('sub_1')
    expect(out).toEqual({ status: 'cancelled', endsAt: null })
  })
})

describe('getSubscription', () => {
  it('proxies to rz.subscriptions.fetch', async () => {
    rz.subscriptions.fetch.mockResolvedValue({ id: 'sub_1', status: 'active' })
    const { getSubscription } = await import('@controller/lib/payments/razorpay-subscriptions')
    const out = await getSubscription('sub_1')
    expect(out).toEqual({ id: 'sub_1', status: 'active' })
    expect(rz.subscriptions.fetch).toHaveBeenCalledWith('sub_1')
  })
})

describe('verifyWebhookSignature', () => {
  const SECRET = 'test-webhook-secret'

  it('accepts a correctly-signed body', async () => {
    const body = '{"event":"subscription.charged"}'
    const sig = crypto.createHmac('sha256', SECRET).update(body).digest('hex')
    const { verifyWebhookSignature } = await import('@controller/lib/payments/razorpay-subscriptions')
    await expect(verifyWebhookSignature(body, sig)).resolves.toBeUndefined()
  })

  it('rejects a tampered body', async () => {
    const sig = crypto.createHmac('sha256', SECRET).update('a').digest('hex')
    const { verifyWebhookSignature } = await import('@controller/lib/payments/razorpay-subscriptions')
    await expect(verifyWebhookSignature('b', sig)).rejects.toThrow(/signature mismatch/i)
  })

  it('throws when the central webhook secret is unset', async () => {
    central.account = { key_id: 'rzp_test_abc', key_secret: 's' }
    const { verifyWebhookSignature } = await import('@controller/lib/payments/razorpay-subscriptions')
    await expect(verifyWebhookSignature('x', 'y')).rejects.toThrow(/webhook secret is not set/)
  })
})
