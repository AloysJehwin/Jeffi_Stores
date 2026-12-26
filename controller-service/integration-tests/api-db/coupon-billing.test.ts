// @vitest-environment node
//
// DB-backed (jeffi_test) flows of platform coupons on the bill (controller lib/billing/coupons.ts, coupon-apply.ts,
// coupon-math.ts): a store's first payment with a plan coupon (its months at once, the subscription after them), a free
// one and the holds behind them; a paying store's share back on its next charges; an add-on free for its months (wallet
// credit: coupon-wallet.test.ts). Every payment event comes twice and out of order. The Razorpay SDK is a fake (no network); emails, invoices
// and provisioning are stubbed.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../packages/store-core/integration-tests/db/harness'
import { endPool } from '../../../packages/store-core/integration-tests/db/helpers'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'

const rz = vi.hoisted(() => ({
  created: [] as any[],
  cancelled: [] as any[],
  refunds: [] as any[],
  subs: {} as Record<string, any>,
  invoices: {} as Record<string, any[]>,
  api: {
    plans: { create: vi.fn(async () => ({ id: `plan_cpn_${Math.random().toString(36).slice(2, 8)}` })) },
    subscriptions: {
      create: vi.fn(async (o: any) => {
        const id = `sub_cpn_${Math.random().toString(36).slice(2, 10)}`
        rz.created.push({ id, ...o })
        return { id, short_url: `https://rzp.test/${id}` }
      }),
      cancel: vi.fn(async (id: string, atCycleEnd: boolean) => (rz.cancelled.push({ id, atCycleEnd }), { status: 'cancelled' })),
      fetch: vi.fn(async (id: string) => rz.subs[id] ?? { id, status: 'created' }),
    },
    payments: {
      refund: vi.fn(async (id: string, o: any) => (rz.refunds.push({ id, ...o }), { id: `rfnd_${rz.refunds.length}`, amount: o.amount, notes: o.notes })),
      fetchMultipleRefund: vi.fn(async (id: string) => ({ items: rz.refunds.filter(r => r.id === id).map((r, i) => ({ id: `rfnd_${i + 1}`, amount: r.amount, notes: r.notes })) })),
    },
    invoices: { all: vi.fn(async (o: any) => ({ items: rz.invoices[o?.subscription_id] ?? [] })) },
  },
}))
vi.mock('@/lib/payments/razorpay', async orig => ({ ...((await orig()) as object), getCentralRazorpay: async () => rz.api }))
const invoices = vi.hoisted(() => ({ later: vi.fn() }))
vi.mock('@/lib/billing/platform-invoice', () => ({ issuePlatformInvoiceLater: invoices.later, issuePlatformInvoice: vi.fn() }))
vi.mock('@/lib/shared/ecom-emails', async orig => {
  const mod = (await orig()) as Record<string, unknown>
  return Object.fromEntries(Object.entries(mod).map(([k, v]) => [k, typeof v === 'function' ? vi.fn().mockResolvedValue(undefined) : v]))
})
vi.mock('@controller/lib/provisioning/trigger', () => ({ triggerProvisioning: vi.fn().mockResolvedValue({ ok: true }), resolveRestoreKey: vi.fn() }))
const store = vi.hoisted(() => ({ startStoreIfReady: vi.fn(async (_tenantId: string) => true), startStore: vi.fn() }))
vi.mock('@controller/lib/provisioning/start-store', () => store)

const SECRET = 'test-webhook-secret'
const DAY = 86_400_000

describe.skipIf(!API_DB_ENABLED)('platform coupons on the bill (real DB)', () => {
  let cp: any
  let engine: typeof import('@controller/lib/billing/subscription')
  let sweep: typeof import('@controller/lib/billing/sweep')
  let math: typeof import('@controller/lib/billing/coupon-math')
  let apply: typeof import('@controller/lib/billing/coupon-apply')
  let shares: typeof import('@controller/lib/billing/coupons')
  let webhookPOST: (req: any) => Promise<Response>
  const tag = crypto.randomBytes(3).toString('hex').toUpperCase()
  const tenants: string[] = []
  const owners: string[] = []

  async function hook(event: string, rzpId: string, payment?: Record<string, unknown>, entity: Record<string, unknown> = {}, at = Date.now()) {
    const raw = JSON.stringify({ event, created_at: Math.floor(at / 1000), payload: { subscription: { entity: { id: rzpId, ...entity } }, ...(payment ? { payment: { entity: payment } } : {}) } })
    const { NextRequest } = await import('next/server')
    const res = await webhookPOST(
      new NextRequest('http://localhost/api/webhooks/razorpay', { method: 'POST', headers: { 'x-razorpay-signature': crypto.createHmac('sha256', SECRET).update(raw).digest('hex') }, body: raw })
    )
    expect(res.status).toBe(200)
  }

  /** A store waiting for its first payment, its owner holding a coupon with these benefits. */
  async function storeWith(benefits: CouponBenefit[] | null, o: { interval?: 'monthly' | 'yearly'; addons?: string[] } = {}) {
    const n = tenants.length
    const tenantId = crypto.randomUUID()
    const ownerId = (await cp.query(`INSERT INTO owners (email) VALUES ($1) RETURNING id`, [`cpn-${n}-${tag.toLowerCase()}@jeffi.test`])).rows[0].id
    tenants.push(tenantId)
    owners.push(ownerId)
    await cp.query(
      `INSERT INTO tenants (id, slug, display_name, status, service_types, store_request, billing_interval, requested_addons)
       VALUES ($1, $2, 'Coupon Store', 'awaiting_payment', '{ecom}'::text[], 'awaiting_payment', $3, $4::text[])`,
      [tenantId, `cpn-${n}-${tag.toLowerCase()}`, o.interval ?? 'monthly', o.addons ?? []]
    )
    await cp.query(`INSERT INTO owner_tenants (owner_id, tenant_id) VALUES ($1, $2)`, [ownerId, tenantId])
    let code: string | null = null
    if (benefits) {
      code = `CPN${n}-${tag}`
      const c = (await cp.query(`INSERT INTO platform_coupons (code, name, benefits) VALUES ($1, 'Test', $2::jsonb) RETURNING id`, [code, JSON.stringify(benefits)])).rows[0]
      await cp.query(`INSERT INTO platform_coupon_claims (coupon_id, owner_id, source) VALUES ($1, $2, 'plan')`, [c.id, ownerId])
    }
    return { tenantId, ownerId, code, payer: { email: `cpn-${n}-${tag.toLowerCase()}@jeffi.test` } }
  }
  /** Another coupon the owner takes later. */
  async function give(ownerId: string, benefits: CouponBenefit[]) {
    const code = `LATE${tenants.length}${Math.random().toString(36).slice(2, 5).toUpperCase()}-${tag}`
    const c = (await cp.query(`INSERT INTO platform_coupons (code, name, benefits) VALUES ($1, 'Test', $2::jsonb) RETURNING id`, [code, JSON.stringify(benefits)])).rows[0]
    const claim = (await cp.query(`INSERT INTO platform_coupon_claims (coupon_id, owner_id, source) VALUES ($1, $2, 'billing') RETURNING id`, [c.id, ownerId])).rows[0]
    return { code, claimId: claim.id as string }
  }
  /** A store whose first payment came (no coupon): it pays ₹2,235 a month from now. */
  async function payingStore(o: { running?: boolean } = {}) {
    const s = await storeWith(null)
    rz.created.length = 0
    await engine.startStoreSubscription(s.tenantId, s.payer, 2235)
    const c = rz.created[0]
    const start = Date.now() - 60_000
    await hook('subscription.charged', c.id, { id: `pay_cpn_p0_${s.tenantId.slice(0, 8)}`, amount: 223500 }, { current_start: Math.floor(start / 1000), current_end: Math.floor(math.addMonths(start, 1) / 1000) })
    if (o.running) await cp.query(`UPDATE tenants SET status = 'active', store_request = NULL WHERE id = $1`, [s.tenantId])
    return { ...s, rzpId: c.id as string, start }
  }
  /** The n-th monthly charge after the first. */
  async function cycle(s: { tenantId: string; rzpId: string; start: number }, n: number, amount = 223500, at = Date.now()) {
    const from = math.addMonths(s.start, n)
    const pay = { id: `pay_cpn_c${n}_${s.tenantId.slice(0, 8)}`, amount }
    const period = { current_start: Math.floor(from / 1000), current_end: Math.floor(math.addMonths(from, 1) / 1000) }
    await hook('subscription.charged', s.rzpId, pay, period, at)
    await hook('subscription.charged', s.rzpId, pay, period, at - 30_000)
    return pay.id
  }
  const chargeOf = async (paymentId: string) => (await cp.query(`SELECT * FROM billing_charges WHERE razorpay_payment_id = $1`, [paymentId])).rows[0]
  const current = async (tenantId: string) => (await cp.query(`SELECT * FROM billing_subscriptions WHERE tenant_id = $1 AND is_current`, [tenantId])).rows[0]
  const uses = async (ownerId: string) =>
    (await cp.query(`SELECT u.id, u.state, u.ref, u.benefit FROM platform_coupon_uses u JOIN platform_coupon_claims c ON c.id = u.claim_id WHERE c.owner_id = $1 ORDER BY u.benefit`, [ownerId])).rows
  const charges = async (tenantId: string) => (await cp.query(`SELECT * FROM billing_charges WHERE tenant_id = $1 ORDER BY charged_at`, [tenantId])).rows
  const lines = async (tenantId: string) => (await cp.query(`SELECT kind, ref, status, coupon FROM billing_lines WHERE tenant_id = $1 AND status <> 'ended' ORDER BY kind`, [tenantId])).rows
  const invoicedFor = (paymentId: string) => invoices.later.mock.calls.map(c => c[0]).filter((i: any) => i.externalRef === paymentId)

  beforeAll(async () => {
    requireTestDb()
    process.env.RAZORPAY_WEBHOOK_SECRET = SECRET
    process.env.RAZORPAY_KEY_ID = 'rzp_test_cpn'
    process.env.RAZORPAY_KEY_SECRET = 'rzp_secret_cpn'
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    engine = await import('@controller/lib/billing/subscription')
    sweep = await import('@controller/lib/billing/sweep')
    math = await import('@controller/lib/billing/coupon-math')
    apply = await import('@controller/lib/billing/coupon-apply')
    shares = await import('@controller/lib/billing/coupons')
    webhookPOST = (await import('@controller/app/api/(public)/webhooks/razorpay/route')).POST as any
  })

  afterAll(async () => {
    const t = tenants
    for (const sql of [
      `DELETE FROM platform_coupon_uses WHERE claim_id IN (SELECT id FROM platform_coupon_claims WHERE owner_id = ANY($2))`,
      `DELETE FROM platform_coupon_claims WHERE owner_id = ANY($2)`,
      `DELETE FROM platform_coupons WHERE code LIKE '%-${tag}'`,
      `DELETE FROM razorpay_subscription_index WHERE tenant_id = ANY($1)`,
      `DELETE FROM billing_charges WHERE tenant_id = ANY($1)`,
      `DELETE FROM billing_lines WHERE tenant_id = ANY($1)`,
      `DELETE FROM billing_subscriptions WHERE tenant_id = ANY($1)`,
      `DELETE FROM settlement_ledger WHERE tenant_id = ANY($1)`,
      `DELETE FROM wallet_ledger WHERE tenant_id = ANY($1)`,
      `DELETE FROM tenant_wallets WHERE tenant_id = ANY($1)`,
      `DELETE FROM showcase_sites WHERE tenant_id = ANY($1)`,
      `DELETE FROM owner_tenants WHERE tenant_id = ANY($1)`,
      `DELETE FROM tenants WHERE id = ANY($1)`,
      `DELETE FROM owners WHERE id = ANY($2)`,
    ]) {
      const params = [sql.includes('$1') ? t : null, sql.includes('$2') ? owners : null].filter(p => p !== null)
      const text = sql.includes('$1') ? sql : sql.replace('$2', '$1')
      await cp.query(text, params).catch(() => {})
    }
    await cp.query(
      `UPDATE platform_infra SET value = (SELECT COALESCE(jsonb_object_agg(k, v), '{}'::jsonb) FROM jsonb_each(value::jsonb) e(k, v) WHERE v::text NOT LIKE '"plan_cpn_%')::text
        WHERE key = 'razorpay_plans'`
    ).catch(() => {})
    await cp.query(`DELETE FROM platform_infra WHERE key = 'razorpay_plans' AND value = '{}'`).catch(() => {})
    await endPool()
  })

  it('without a coupon the first checkout is what it always was', async () => {
    const s = await storeWith(null)
    rz.created.length = 0
    const r = await engine.startStoreSubscription(s.tenantId, s.payer, 2235)
    expect(r.status).toBe('checkout')
    expect(rz.created[0]).not.toHaveProperty('start_at')
    expect(rz.created[0]).not.toHaveProperty('addons')
    expect(await current(s.tenantId)).toMatchObject({ amount_paise: 223500, upfront_paise: 0, start_at: null, coupon: null })
  })

  it('half off the first month: that month at once at half price, the plan a month later, each event once', async () => {
    const half: CouponBenefit = { kind: 'plan', percentOff: 50, amountOffInr: null, months: 1, plans: null }
    const s = await storeWith([half])
    rz.created.length = 0
    const before = Date.now()
    expect((await engine.startStoreSubscription(s.tenantId, s.payer, 2235)).status).toBe('checkout')
    const c = rz.created[0]
    const sub = await current(s.tenantId)
    // Razorpay: the plan at its normal price from a month on, the first month as the upfront item.
    expect(c.addons).toEqual([{ item: { name: `First month with coupon ${s.code}`, amount: 111750, currency: 'INR' } }])
    expect(Math.abs(c.start_at * 1000 - math.addMonths(before, 1))).toBeLessThan(10_000)
    expect(sub).toMatchObject({ amount_paise: 223500, upfront_paise: 111750, status: 'created' })
    expect(sub.coupon).toMatchObject({ codes: [s.code], first: { code: s.code, paise: 111750, periodMonths: 1, percentOff: 50 } })
    expect(await uses(s.ownerId)).toEqual([expect.objectContaining({ state: 'held', ref: sub.id })])

    // The payment as a charge, twice (the second sent earlier: out of order), the authorisation carrying it, then
    // the sweep's replay of its invoice. Identical bodies would stop at the webhook inbox; these reach billing.
    const pay = { id: `pay_cpn_a_${tag}`, amount: 111750, invoice_id: `inv_cpn_a_${tag}` }
    await hook('subscription.charged', c.id, pay)
    await hook('subscription.charged', c.id, pay, {}, Date.now() - 30_000)
    await hook('subscription.authenticated', c.id, pay, { status: 'authenticated' })
    rz.subs[c.id] = { id: c.id, status: 'authenticated' }
    rz.invoices[c.id] = [{ id: pay.invoice_id, status: 'paid', payment_id: pay.id, amount: pay.amount, paid_at: Math.floor(Date.now() / 1000) }]
    await sweep.replaySubscription(await engine.getBillingSubscription(sub.id).then(x => x!), 'test')

    const ch = await charges(s.tenantId)
    expect(ch).toHaveLength(1)
    expect(ch[0]).toMatchObject({ amount_paise: 111750, razorpay_payment_id: pay.id, refunded_paise: 0 })
    expect(new Date(ch[0].period_end).getTime()).toBe(new Date(sub.start_at).getTime())
    expect(invoicedFor(pay.id)).toEqual([expect.objectContaining({ amountInr: 1117.5, description: expect.stringContaining(`coupon ${s.code}`) })])
    expect(await lines(s.tenantId)).toEqual([expect.objectContaining({ kind: 'store_plan', status: 'active' })])
    expect(await uses(s.ownerId)).toEqual([expect.objectContaining({ state: 'used', ref: sub.id })])
    const after = await current(s.tenantId)
    expect(after).toMatchObject({ status: 'authenticated', coupon: expect.objectContaining({ startedAt: expect.any(String), paymentId: pay.id }) })
    expect(store.startStoreIfReady.mock.calls.filter(x => x[0] === s.tenantId)).toHaveLength(1)
    const t = (await cp.query(`SELECT subscription_status FROM tenants WHERE id = $1`, [s.tenantId])).rows[0]
    expect(t.subscription_status).toBe('active')

    // The plan's own first charge, a month later, is an ordinary cycle at the normal price.
    const later = new Date(sub.start_at).getTime() + 60_000
    const cycle = { id: `pay_cpn_a2_${tag}`, amount: 223500 }
    const period = { current_start: Math.floor(new Date(sub.start_at).getTime() / 1000), current_end: Math.floor(math.addMonths(new Date(sub.start_at).getTime(), 1) / 1000) }
    await hook('subscription.charged', c.id, cycle, period, later)
    await hook('subscription.charged', c.id, cycle, period, later + 5_000)
    expect((await charges(s.tenantId)).map((x: any) => x.amount_paise)).toEqual([111750, 223500])
    expect(invoicedFor(cycle.id)).toEqual([expect.objectContaining({ amountInr: 2235, description: expect.not.stringContaining('coupon') })])
    expect(rz.refunds.filter(r => r.id === cycle.id)).toEqual([])
  })

  it('an upgrade in the prepaid months pays the coupon price difference for the rest of them; the new plan starts after them', async () => {
    const s = await storeWith([{ kind: 'plan', percentOff: 50, amountOffInr: null, months: 1, plans: null }])
    rz.created.length = 0
    await engine.startStoreSubscription(s.tenantId, s.payer, 2235)
    const c = rz.created[0]
    await hook('subscription.charged', c.id, { id: `pay_cpn_up_${tag}`, amount: 111750 })
    const sub = await current(s.tenantId)
    const r = await engine.changeStorePlan(s.tenantId, { planSlug: 'bigger', interval: 'monthly', priceInrMonth: 4470 }, s.payer)
    expect(r.status).toBe('checkout')
    const rep = rz.created[1]
    expect(rep.start_at).toBe(Math.floor(new Date(sub.start_at).getTime() / 1000))
    // Half of ₹4,470 less half of ₹2,235 for (nearly) the whole month left.
    expect(Math.abs(rep.addons[0].item.amount - 111750)).toBeLessThan(100)
    const row = (await cp.query(`SELECT amount_paise, coupon FROM billing_subscriptions WHERE razorpay_subscription_id = $1`, [rep.id])).rows[0]
    expect(row.amount_paise).toBe(447000)
    expect(row.coupon.prepaid).toMatchObject({ code: s.code, planSlug: 'bigger', until: new Date(sub.start_at).toISOString() })
    // A downgrade instead: nothing to pay now, the lower price from the subscription's first charge.
    const d = await engine.changeStorePlan(s.tenantId, { planSlug: 'smaller', interval: 'monthly', priceInrMonth: 1500 }, s.payer)
    expect(d.status).toBe('scheduled')
    expect(rz.created[2]).not.toHaveProperty('addons')
    expect(rz.created[2].start_at).toBe(Math.floor(new Date(sub.start_at).getTime() / 1000))
  })

  it('a first payment of ₹0 starts on the authorisation alone, once', async () => {
    const free: CouponBenefit = { kind: 'plan', percentOff: 100, amountOffInr: null, months: 2, plans: null }
    const s = await storeWith([free])
    rz.created.length = 0
    await engine.startStoreSubscription(s.tenantId, s.payer, 2235)
    const c = rz.created[0]
    expect(c).not.toHaveProperty('addons')
    expect(Math.abs(c.start_at * 1000 - math.addMonths(Date.now(), 2))).toBeLessThan(10_000)
    const sub = await current(s.tenantId)
    expect(sub.coupon.first).toMatchObject({ paise: 0, offPaise: 447000, periodMonths: 2 })

    // The authorisation twice, the second one older (out of order), and the callback's replay: it starts once.
    await hook('subscription.authenticated', c.id, undefined, { status: 'authenticated' })
    await hook('subscription.authenticated', c.id, undefined, { status: 'authenticated' }, Date.now() - 60_000)
    rz.subs[c.id] = { id: c.id, status: 'authenticated' }
    await sweep.replaySubscription(await engine.getBillingSubscription(sub.id).then(x => x!), 'test')
    expect(await charges(s.tenantId)).toEqual([])
    expect(invoices.later.mock.calls.filter(x => x[0].tenantId === s.tenantId)).toEqual([])
    expect(await uses(s.ownerId)).toEqual([expect.objectContaining({ state: 'used', ref: sub.id })])
    expect(await lines(s.tenantId)).toEqual([expect.objectContaining({ kind: 'store_plan', status: 'active' })])
    expect(store.startStoreIfReady.mock.calls.filter(x => x[0] === s.tenantId)).toHaveLength(1)
  })

  it('only the sweep sees the payment: it starts the first period once', async () => {
    const s = await storeWith([{ kind: 'plan', percentOff: null, amountOffInr: 500, months: 3, plans: null }])
    rz.created.length = 0
    await engine.startStoreSubscription(s.tenantId, s.payer, 2235)
    const c = rz.created[0]
    // ₹2,235 − ₹500, three months at once.
    expect(c.addons[0].item.amount).toBe(3 * 173500)
    const sub = await current(s.tenantId)
    rz.subs[c.id] = { id: c.id, status: 'authenticated' }
    rz.invoices[c.id] = [{ id: `inv_cpn_s_${tag}`, status: 'paid', payment_id: `pay_cpn_s_${tag}`, amount: 3 * 173500, paid_at: Math.floor(Date.now() / 1000) }]
    await sweep.runBillingSweep()
    await sweep.runBillingSweep()
    expect((await charges(s.tenantId)).map((x: any) => x.amount_paise)).toEqual([520500])
    expect(await uses(s.ownerId)).toEqual([expect.objectContaining({ state: 'used', ref: sub.id })])
    expect(store.startStoreIfReady.mock.calls.filter(x => x[0] === s.tenantId)).toHaveLength(1)
  })

  it('a store that pays already gets the coupon’s share back on its next charges, once each, and the invoice shows what remains', async () => {
    const s = await payingStore()
    const late = await give(s.ownerId, [{ kind: 'plan', percentOff: 50, amountOffInr: null, months: 2, plans: null }])
    expect(await apply.applyOwnerCoupons(s.ownerId)).toBe(1)
    const [plan] = await lines(s.tenantId)
    expect(plan.coupon).toMatchObject({ code: late.code, monthsLeft: 2, ref: expect.stringMatching(/^line:/) })
    expect(await uses(s.ownerId)).toEqual([expect.objectContaining({ state: 'held', ref: plan.coupon.ref })])
    // Taking it again changes nothing.
    expect(await apply.applyOwnerCoupons(s.ownerId)).toBe(0)

    const p1 = await cycle(s, 1)
    expect(await chargeOf(p1)).toMatchObject({ amount_paise: 223500, refunded_paise: 111750, coupon: expect.objectContaining({ paise: 111750, state: 'done', codes: [late.code] }) })
    expect(rz.refunds.filter(r => r.id === p1)).toEqual([expect.objectContaining({ amount: 111750, notes: expect.objectContaining({ reason: 'billing_coupon' }) })])
    expect(invoicedFor(p1)).toEqual([expect.objectContaining({ amountInr: 1117.5, description: expect.stringContaining(`coupon ${late.code}`) })])
    expect(await uses(s.ownerId)).toEqual([expect.objectContaining({ state: 'used' })])
    expect((await lines(s.tenantId))[0].coupon).toMatchObject({ monthsLeft: 1 })

    // The plan's price went up meanwhile: half of the new price.
    await cp.query(`UPDATE billing_lines SET amount_paise = 300000 WHERE tenant_id = $1 AND kind = 'store_plan'`, [s.tenantId])
    await cp.query(`UPDATE billing_subscriptions SET amount_paise = 300000 WHERE tenant_id = $1 AND is_current`, [s.tenantId])
    const p2 = await cycle(s, 2, 300000)
    expect(await chargeOf(p2)).toMatchObject({ refunded_paise: 150000, coupon: expect.objectContaining({ paise: 150000, state: 'done' }) })
    expect((await lines(s.tenantId))[0].coupon).toBeNull()
    // Over: the next charge is the full price.
    const p3 = await cycle(s, 3, 300000)
    expect(await chargeOf(p3)).toMatchObject({ refunded_paise: 0, coupon: null })
    expect(rz.refunds.filter(r => r.id === p3)).toEqual([])
  })

  it('a share Razorpay refused is given back by the sweep, never twice', async () => {
    const s = await payingStore()
    await give(s.ownerId, [{ kind: 'plan', percentOff: null, amountOffInr: 1000, months: 3, plans: null }])
    await apply.applyOwnerCoupons(s.ownerId)
    rz.api.payments.refund.mockRejectedValueOnce(new Error('Razorpay is down'))
    const p1 = await cycle(s, 1)
    const c1 = await chargeOf(p1)
    expect(c1).toMatchObject({ refunded_paise: 0, coupon: expect.objectContaining({ paise: 100000, state: 'refunding' }) })
    // A sweep within ten minutes leaves it to the run that holds it.
    expect(await shares.sweepCouponRefunds()).toBe(0)
    await cp.query(`UPDATE billing_charges SET coupon = coupon || jsonb_build_object('claimedAt', now() - interval '11 minutes') WHERE id = $1`, [c1.id])
    expect(await shares.sweepCouponRefunds()).toBe(1)
    expect(await shares.sweepCouponRefunds()).toBe(0)
    expect(rz.refunds.filter(r => r.id === p1)).toEqual([expect.objectContaining({ amount: 100000 })])
    expect(await chargeOf(p1)).toMatchObject({ refunded_paise: 100000, coupon: expect.objectContaining({ state: 'done' }) })

    // The refund went through but its record was lost: the sweep finds it at Razorpay and only records it.
    const p2 = await cycle(s, 2)
    const c2 = await chargeOf(p2)
    await cp.query(`UPDATE billing_charges SET refunded_paise = 0, coupon = coupon || jsonb_build_object('state', 'refunding', 'claimedAt', now() - interval '11 minutes') WHERE id = $1`, [c2.id])
    expect(await shares.sweepCouponRefunds()).toBe(1)
    expect(rz.refunds.filter(r => r.id === p2)).toHaveLength(1)
    expect(await chargeOf(p2)).toMatchObject({ refunded_paise: 100000, coupon: expect.objectContaining({ state: 'done' }) })
  })

  it('an add-on the store doesn’t have runs free for its months, nothing to pay, and ends by itself after a reminder', async () => {
    const s = await payingStore({ running: true })
    const before = rz.created.length
    const late = await give(s.ownerId, [{ kind: 'addon', addon: 'ad_free', months: 2 }])
    expect(await apply.applyOwnerCoupons(s.ownerId)).toBe(1)
    expect(rz.created.length).toBe(before)
    const ad = (await lines(s.tenantId)).find((l: any) => l.kind === 'ad_free')
    expect(ad).toMatchObject({ status: 'trial', coupon: expect.objectContaining({ code: late.code, freeUntil: expect.any(String) }) })
    const until = Date.parse(ad.coupon.freeUntil)
    expect(Math.abs(until - math.addMonths(Date.now(), 2))).toBeLessThan(10_000)
    const t = (await cp.query(`SELECT ad_free_until FROM tenants WHERE id = $1`, [s.tenantId])).rows[0]
    expect(new Date(t.ad_free_until).getTime()).toBe(until)
    expect(await uses(s.ownerId)).toEqual([expect.objectContaining({ state: 'used' })])
    // The card: free with the coupon until that day.
    expect((await engine.lineBillingState(s.tenantId, 'ad_free')).coupon).toEqual({ code: late.code, freeUntil: new Date(until).toISOString(), monthsLeft: 0 })

    // A week before its end: the reminder, in its own words, once.
    const mail = (await import('@/lib/shared/ecom-emails')).sendBillingEmail as any
    await cp.query(`UPDATE billing_lines SET trial_ends_at = now() + interval '5 days' WHERE tenant_id = $1 AND kind = 'ad_free'`, [s.tenantId])
    await sweep.runBillingSweep()
    await sweep.runBillingSweep()
    const reminders = mail.mock.calls.filter((c: any[]) => c[0]?.email === s.payer.email && String(c[1]?.subject).includes('free with your coupon'))
    expect(reminders).toHaveLength(1)
    expect(reminders[0][1].subject).toContain('Ad-free store')
    // Its end: the line ends, nothing was charged.
    await cp.query(`UPDATE billing_lines SET trial_ends_at = now() - interval '1 minute' WHERE tenant_id = $1 AND kind = 'ad_free'`, [s.tenantId])
    await sweep.runBillingSweep()
    expect((await lines(s.tenantId)).find((l: any) => l.kind === 'ad_free')).toBeUndefined()
    expect(rz.created.length).toBe(before)
  })

  it('an add-on coupon on an add-on the store pays gives its price back on the next charges', async () => {
    const s = await payingStore({ running: true })
    await cp.query(`UPDATE billing_lines SET status = 'active' WHERE tenant_id = $1`, [s.tenantId])
    const sub = await current(s.tenantId)
    await cp.query(`INSERT INTO billing_lines (tenant_id, kind, ref, amount_paise, status, subscription_id) VALUES ($1, 'ad_free', '', 50000, 'active', $2)`, [s.tenantId, sub.id])
    await cp.query(`UPDATE billing_subscriptions SET amount_paise = 273500 WHERE id = $1`, [sub.id])
    const late = await give(s.ownerId, [{ kind: 'addon', addon: 'ad_free', months: 1 }])
    expect(await apply.applyOwnerCoupons(s.ownerId)).toBe(1)
    expect((await engine.lineBillingState(s.tenantId, 'ad_free')).coupon).toEqual({ code: late.code, freeUntil: null, monthsLeft: 1 })
    await cp.query(`UPDATE billing_subscriptions SET billing_interval = 'yearly' WHERE id = $1`, [sub.id])
    expect((await engine.lineBillingState(s.tenantId, 'ad_free')).coupon).toEqual({ code: late.code, freeUntil: null, monthsLeft: 1, yearly: true })
    await cp.query(`UPDATE billing_subscriptions SET billing_interval = 'monthly' WHERE id = $1`, [sub.id])
    const p1 = await cycle(s, 1, 273500)
    expect(await chargeOf(p1)).toMatchObject({ refunded_paise: 50000, coupon: expect.objectContaining({ paise: 50000 }) })
    expect(invoicedFor(p1)).toEqual([expect.objectContaining({ amountInr: 2235 })])
    expect((await lines(s.tenantId)).find((l: any) => l.kind === 'ad_free').coupon).toBeNull()
  })

  it('an add-on ticked at sign-up with a coupon is left out of the first payment for the months inside it; the rest come back after the next charges, once each', async () => {
    const half: CouponBenefit = { kind: 'plan', percentOff: 50, amountOffInr: null, months: 1, plans: null }
    const s = await storeWith([half], { addons: ['ad_free'] })
    const ads = await give(s.ownerId, [{ kind: 'addon', addon: 'ad_free', months: 3 }])
    rz.created.length = 0
    expect((await engine.startStoreSubscription(s.tenantId, s.payer, 2235)).status).toBe('checkout')
    const c = rz.created[0]
    const sub = await current(s.tenantId)
    // The first month: half the plan, the add-on not charged; from then on both at their prices.
    expect(c.addons).toEqual([{ item: { name: `First month with coupon ${s.code}`, amount: 111750, currency: 'INR' } }])
    expect(sub).toMatchObject({ amount_paise: 273500, upfront_paise: 111750 })
    expect((await lines(s.tenantId)).find((l: any) => l.kind === 'ad_free').coupon).toMatchObject({ code: ads.code, monthsLeft: 2 })
    const preview = await import('@controller/lib/billing/coupon-preview')
    // The payment page and the approval mail say what comes back after the first payment.
    expect(await preview.checkoutAddonBacks(s.tenantId)).toEqual([{ id: 'ad_free', code: ads.code, months: 2, backPaise: 50000, yearly: false }])
    const pay = { id: `pay_cpn_ad_${tag}`, amount: 111750 }
    await hook('subscription.charged', c.id, pay)
    await hook('subscription.charged', c.id, pay, {}, Date.now() - 30_000)
    await hook('subscription.authenticated', c.id, pay, { status: 'authenticated' })
    expect(rz.refunds.filter(r => r.id === pay.id)).toEqual([])

    const s2 = { tenantId: s.tenantId, rzpId: c.id as string, start: new Date(sub.start_at).getTime() }
    const p0 = await cycle(s2, 0, 273500, s2.start + 60_000)
    expect(await chargeOf(p0)).toMatchObject({ amount_paise: 273500, refunded_paise: 50000, coupon: expect.objectContaining({ paise: 50000, state: 'done', codes: [ads.code] }) })
    expect(rz.refunds.filter(r => r.id === p0)).toEqual([expect.objectContaining({ amount: 50000 })])
    const p1 = await cycle(s2, 1, 273500, math.addMonths(s2.start, 1) + 60_000)
    expect(await chargeOf(p1)).toMatchObject({ refunded_paise: 50000 })
    expect((await lines(s.tenantId)).find((l: any) => l.kind === 'ad_free').coupon).toBeNull()
    expect(await preview.checkoutAddonBacks(s.tenantId)).toEqual([])
    const p2 = await cycle(s2, 2, 273500, math.addMonths(s2.start, 2) + 60_000)
    expect(await chargeOf(p2)).toMatchObject({ refunded_paise: 0, coupon: null })
    expect((await uses(s.ownerId)).map((u: any) => u.state)).toEqual(['used', 'used'])
  })

  it('an add-on coupon at sign-up without a plan coupon: the add-on is charged with the plan and comes back after each charge of its months, once each', async () => {
    const s = await storeWith(null, { addons: ['ad_free'] })
    const ads = await give(s.ownerId, [{ kind: 'addon', addon: 'ad_free', months: 2 }])
    rz.created.length = 0
    expect((await engine.startStoreSubscription(s.tenantId, s.payer, 2235)).status).toBe('checkout')
    const c = rz.created[0]
    expect(c.addons ?? []).toEqual([])
    const sub = await current(s.tenantId)
    expect(sub).toMatchObject({ amount_paise: 273500 })
    expect((await lines(s.tenantId)).find((l: any) => l.kind === 'ad_free').coupon).toMatchObject({ code: ads.code, monthsLeft: 2 })
    const preview = await import('@controller/lib/billing/coupon-preview')
    expect(await preview.checkoutAddonBacks(s.tenantId)).toEqual([{ id: 'ad_free', code: ads.code, months: 2, backPaise: 50000, yearly: false }])
    await cp.query(`UPDATE billing_subscriptions SET billing_interval = 'yearly' WHERE id = $1`, [sub.id])
    expect(await preview.checkoutAddonBacks(s.tenantId)).toEqual([{ id: 'ad_free', code: ads.code, months: 2, backPaise: 83333, yearly: true }])
    await cp.query(`UPDATE billing_subscriptions SET billing_interval = 'monthly' WHERE id = $1`, [sub.id])

    const s2 = { tenantId: s.tenantId, rzpId: c.id as string, start: Date.now() - 60_000 }
    const p0 = await cycle(s2, 0, 273500)
    await hook('subscription.authenticated', c.id, { id: p0, amount: 273500 }, { status: 'authenticated' })
    expect(await chargeOf(p0)).toMatchObject({ amount_paise: 273500, refunded_paise: 50000, coupon: expect.objectContaining({ paise: 50000, state: 'done', codes: [ads.code] }) })
    expect(rz.refunds.filter(r => r.id === p0)).toEqual([expect.objectContaining({ amount: 50000 })])
    const p1 = await cycle(s2, 1, 273500)
    expect(await chargeOf(p1)).toMatchObject({ refunded_paise: 50000 })
    expect((await lines(s.tenantId)).find((l: any) => l.kind === 'ad_free').coupon).toBeNull()
    const p2 = await cycle(s2, 2, 273500)
    expect(await chargeOf(p2)).toMatchObject({ refunded_paise: 0, coupon: null })
    expect((await uses(s.ownerId)).map((u: any) => u.state)).toEqual(['used'])
  })

  it('a new first checkout takes the coupon over; one that ends unpaid gives it back', async () => {
    const s = await storeWith([{ kind: 'plan', percentOff: 50, amountOffInr: null, months: 1, plans: null }])
    await engine.startStoreSubscription(s.tenantId, s.payer, 2235)
    const first = await current(s.tenantId)
    const [held] = await uses(s.ownerId)
    // Made again before the owner paid (as when they take a coupon then): the new checkout holds the same benefit.
    await engine.startStoreSubscription(s.tenantId, s.payer, 2235)
    const second = await current(s.tenantId)
    expect(second.id).not.toBe(first.id)
    expect((await cp.query(`SELECT status FROM billing_subscriptions WHERE id = $1`, [first.id])).rows[0].status).toBe('abandoned')
    expect(await uses(s.ownerId)).toEqual([expect.objectContaining({ id: held.id, state: 'held', ref: second.id })])
    expect(second.coupon.first.paise).toBe(111750)
    // The old checkout paid after all: refunded in full, nothing starts.
    const old = rz.created.find(x => x.notes.billing_subscription_id === first.id)
    await hook('subscription.charged', old.id, { id: `pay_cpn_old_${tag}`, amount: 111750 })
    expect(rz.refunds.filter(r => r.id === `pay_cpn_old_${tag}`)).toEqual([expect.objectContaining({ amount: 111750 })])
    expect(await uses(s.ownerId)).toEqual([expect.objectContaining({ state: 'held', ref: second.id })])
    // Razorpay expires the unpaid one (only the sweep hears of it): the coupon is the owner's again.
    rz.subs[second.razorpay_subscription_id] = { id: second.razorpay_subscription_id, status: 'expired' }
    await sweep.replaySubscription(await engine.getBillingSubscription(second.id).then(x => x!), 'test')
    expect(await uses(s.ownerId)).toEqual([expect.objectContaining({ state: 'released' })])
  })

  it('the sign-up wizard and the plan change get the coupon’s numbers from the server, holding nothing', async () => {
    const preview = await import('@controller/lib/billing/coupon-preview')
    const s = await storeWith([{ kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: null }])
    const ads = await give(s.ownerId, [{ kind: 'addon', addon: 'ad_free', months: 2 }])
    expect(await preview.signupCoupon({ ownerId: s.ownerId, planSlug: 'grow', interval: 'monthly', planPaise: 223500, addons: ['ad_free'] })).toEqual({
      plan: { code: s.code, offPaise: 111750, months: 3, firstPaise: 335250, thenPaise: 223500, interval: 'monthly', cyclePaise: 223500, backPaise: 0 },
      addons: [{ id: 'ad_free', code: ads.code, months: 2 }],
      prepaidUntil: null,
    })
    expect(await uses(s.ownerId)).toEqual([])
    const none = await storeWith(null)
    expect(await preview.signupCoupon({ ownerId: none.ownerId, planSlug: 'grow', interval: 'monthly', planPaise: 223500, addons: ['ad_free'] })).toBeNull()

    // A paying store with a plan coupon changes plan: half of the new price back on each of its next 2 charges;
    // yearly, the year's share once.
    const p = await payingStore()
    const late = await give(p.ownerId, [{ kind: 'plan', percentOff: 50, amountOffInr: null, months: 2, plans: null }])
    expect(await apply.applyOwnerCoupons(p.ownerId)).toBe(1)
    expect(await preview.runningPlanCoupon(p.tenantId, { planSlug: 'scale', interval: 'monthly', monthlyPaise: 400000 })).toEqual({
      plan: { code: late.code, offPaise: 200000, months: 2, firstPaise: null, thenPaise: 400000, interval: 'monthly', cyclePaise: 400000, backPaise: 200000 },
      addons: [],
      prepaidUntil: null,
    })
    expect((await preview.runningPlanCoupon(p.tenantId, { planSlug: 'scale', interval: 'yearly', monthlyPaise: 400000 }))?.plan).toMatchObject({ backPaise: 333333, cyclePaise: 4000000 })
    expect(await preview.runningPlanCoupon(none.tenantId, { planSlug: 'scale', interval: 'monthly', monthlyPaise: 400000 })).toBeNull()

    // The billing page: what comes back of the next charge, and the plan line's coupon.
    const overview = await import('@controller/lib/billing/overview')
    let o = await overview.billingOverview(p.tenantId)
    expect(o.nextCoupon).toEqual({ paise: 111750, codes: [late.code] })
    expect(o.lines.find(l => l.kind === 'store_plan')?.coupon).toEqual({ code: late.code, freeUntil: null, monthsLeft: 2, offPaise: 111750 })
    // A yearly bill: its 2 months come back once, after the next yearly charge.
    await cp.query(`UPDATE billing_subscriptions SET billing_interval = 'yearly', amount_paise = 2235000 WHERE tenant_id = $1 AND is_current`, [p.tenantId])
    o = await overview.billingOverview(p.tenantId)
    expect(o.nextCoupon).toEqual({ paise: 186250, codes: [late.code] })
    expect(o.lines.find(l => l.kind === 'store_plan')?.coupon).toEqual({ code: late.code, freeUntil: null, monthsLeft: 2, offPaise: 111750, yearly: true, backPaise: 186250 })
    // Without a coupon the overview has none of it.
    expect(await overview.billingOverview(none.tenantId)).not.toHaveProperty('nextCoupon')
  })

  it('a Showcase coupon waits for the site the owner picks, then makes it free for its months, once', async () => {
    const s = await payingStore({ running: true })
    const [siteA, siteB] = [crypto.randomUUID(), crypto.randomUUID()]
    await cp.query(
      `INSERT INTO showcase_sites (id, tenant_id, owner_id, slug, status, business, page, published_at, trial_ends_at)
       VALUES ($1, $3, $4, $5, 'live', '{"name":"Bakery"}'::jsonb, '{}'::jsonb, now(), now() + interval '3 days'), ($2, $3, $4, $6, 'draft', '{}'::jsonb, NULL, NULL, NULL)`,
      [siteA, siteB, s.tenantId, s.ownerId, `cpn-a-${tag.toLowerCase()}`, `cpn-b-${tag.toLowerCase()}`]
    )
    const late = await give(s.ownerId, [{ kind: 'addon', addon: 'showcase_site', months: 2 }])
    // Two sites: it doesn't place itself; the billing page offers both.
    expect(await apply.applyOwnerCoupons(s.ownerId)).toBe(0)
    expect(await apply.siteCouponPicks(s.tenantId)).toEqual([
      { claimId: late.claimId, index: 0, code: late.code, kind: 'showcase_site', months: 2, sites: [{ id: siteA, name: 'Bakery' }, { id: siteB, name: `cpn-b-${tag.toLowerCase()}` }] },
    ])
    expect(await apply.takeAddonCoupon(s.tenantId, { kind: 'showcase_site', ref: siteA }, { claimId: late.claimId, index: 0 })).toBe(true)
    expect(await apply.takeAddonCoupon(s.tenantId, { kind: 'showcase_site', ref: siteA }, { claimId: late.claimId, index: 0 })).toBe(false)
    expect(await apply.takeAddonCoupon(s.tenantId, { kind: 'showcase_site', ref: siteB }, { claimId: late.claimId, index: 0 })).toBe(false)
    expect(await apply.siteCouponPicks(s.tenantId)).toEqual([])
    expect(await uses(s.ownerId)).toEqual([expect.objectContaining({ state: 'used' })])

    const line = (await lines(s.tenantId)).find((l: any) => l.kind === 'showcase_site')
    expect(line).toMatchObject({ ref: siteA, status: 'trial', coupon: expect.objectContaining({ code: late.code }) })
    const until = Date.parse(line.coupon.freeUntil)
    expect(Math.abs(until - math.addMonths(Date.now(), 2))).toBeLessThan(10_000)
    expect(new Date((await cp.query(`SELECT paid_until FROM showcase_sites WHERE id = $1`, [siteA])).rows[0].paid_until).getTime()).toBe(until)
    // Its page: free until the coupon's end, past its own trial, and nothing to approve.
    const row = (await (await import('@/lib/showcase/store')).listShowcasesByTenant(s.tenantId)).find(x => x.id === siteA)!
    const state = await (await import('@controller/lib/showcase/state')).showcaseConsoleState(row)
    expect(state).toMatchObject({ free: true, lapsed: false, trialEndsAt: new Date(until).toISOString(), pausesOn: new Date(until).toISOString(), coupon: { code: late.code, freeUntil: new Date(until).toISOString(), monthsLeft: 0 } })
    // The sweep leaves it online until then.
    await sweep.runBillingSweep()
    expect((await cp.query(`SELECT status FROM showcase_sites WHERE id = $1`, [siteA])).rows[0].status).toBe('live')
  })
})
