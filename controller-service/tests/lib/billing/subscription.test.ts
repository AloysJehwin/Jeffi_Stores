import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ lines: [] as any[], current: null as any, failInsert: false, calls: [] as { sql: string; params: any[] }[] }))
const query = vi.hoisted(() =>
  vi.fn(async (sql: string, params: any[] = []) => {
    db.calls.push({ sql, params })
    if (db.failInsert && sql.includes('INSERT INTO billing_subscriptions')) throw new Error('db down')
    if (/FROM billing_lines WHERE tenant_id = \$1/.test(sql) && sql.startsWith('SELECT')) return { rows: db.lines }
    if (/FROM billing_subscriptions WHERE tenant_id = \$1 AND is_current/.test(sql)) return { rows: db.current ? [db.current] : [] }
    if (sql.includes('uuid_generate_v4() AS id')) return { rows: [{ id: 'bs-new' }] }
    if (sql.startsWith('SELECT slug FROM tenants')) return { rows: [{ slug: 'acme' }] }
    if (sql.includes('INSERT INTO billing_lines')) return { rows: [{ id: 'l-new', tenant_id: params[0], kind: params[1], ref: params[2], amount_paise: params[3], status: params[4], created_at: new Date().toISOString() }] }
    if (sql.startsWith('UPDATE billing_subscriptions SET status = \'abandoned\'')) return { rows: [], rowCount: 0 }
    return { rows: [], rowCount: 0 }
  })
)
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query, connect: async () => ({ query, release: () => {} }) }),
}))
vi.mock('@/lib/billing/ad-free', () => ({ AD_FREE_PRICE_INR: 500 }))
vi.mock('@/lib/billing/messaging-addon', () => ({ getMessagingAddonPricing: vi.fn().mockResolvedValue({ priceInr: 500 }), invalidateMessagingEntitlement: vi.fn() }))
const rz = vi.hoisted(() => ({
  createBillingSubscription: vi.fn(),
  cancelSubscription: vi.fn(),
  getSubscription: vi.fn(),
}))
vi.mock('@controller/lib/payments/razorpay-subscriptions', () => ({ ...rz, centralRazorpayMode: async () => 'test' }))

// What the store is charged in (country-prices.ts storeMoney): rupees in India by default.
const prices = vi.hoisted(() => ({ storeMoney: vi.fn(), fixTenantPrices: vi.fn() }))
vi.mock('@controller/lib/region/country-prices', () => prices)
const wallet = vi.hoisted(() => ({ setWalletRate: vi.fn(async () => ({ ok: true, moved: 0 })) }))
vi.mock('@/lib/payments/wallet', () => wallet)

import { applyChange, planChange, isPaying } from '@controller/lib/billing/subscription'
import { PaymentAbroadOff } from '@controller/lib/region/intl-billing'
import { storeTermsOf, type TermsSet } from '@jeffi/pricing'
import { CurrencyNotCharged, NoPriceVersion } from '@controller/lib/billing/currency'
import { DAY, NOW, T, iso, line, sub } from './fixtures'

const RUPEE_BOOK = { currency: 'INR', fx: null, month: (inr: number) => inr, unit: (inr: number) => inr, own: () => null, normal: (n: number) => n }
const rupees = (pay: 'india' | 'card' | 'ask') => ({
  terms: storeTermsOf({ india: pay === 'india', switchOn: pay !== 'ask', ticked: [], fixed: null, live: null, subscribed: null }),
  money: RUPEE_BOOK,
})
// A made-up US version: $0.012 a rupee with 10% on top, whole dollars less a cent, its own Showcase site price.
const US: TermsSet = { id: 'set-us', country: 'US', currency: 'USD', rate: 0.012, factor: 1.1, rateAsOf: '2026-12-28' }
const dollars = (o: { chargeable?: boolean; subscribed?: string | null } = {}) => ({
  terms: storeTermsOf({ india: false, switchOn: true, ticked: o.chargeable === false ? ['INR'] : ['INR', 'USD'], fixed: US, live: null, subscribed: o.subscribed ?? null }),
  money: {
    currency: 'USD',
    fx: { perInr: 0.0132, asOf: '2026-12-28' },
    month: (inr: number) => Math.max(1, Math.round(inr * 0.0132)) - 0.01,
    unit: (inr: number) => Math.round(inr * 0.0132 * 100) / 100,
    own: (id: string) => (id === 'showcase_site' ? 4.99 : null),
    normal: (n: number) => n,
  },
})

const store = (o = {}) => line({ kind: 'store_plan', amountPaise: 299900, ...o })
const site = (ref: string, o = {}) => line({ kind: 'showcase_site', ref, amountPaise: 20000, ...o })
const trial = (ref: string, days: number, o = {}) => site(ref, { status: 'trial', trialEndsAt: iso(NOW + days * DAY), ...o })

describe('planChange: first subscriptions', () => {
  it('starts autopay for a trial site when its trial ends, charging for it (decision 1)', () => {
    const t = trial('a', 4)
    const p = planChange(T, [t], null, { add: [{ kind: 'showcase_site', ref: 'a', amountPaise: 20000 }] }, NOW)
    expect(p.kind).toBe('new')
    expect(p.covered.map(l => l.id)).toEqual([t.id])
    expect(p.cyclePaise).toBe(20000)
    expect(p.startAt).toBe(NOW + 4 * DAY)
    expect(p.upfrontPaise).toBe(0)
  })

  it('charges every chosen trial from the earliest trial end', () => {
    const a = trial('a', 3)
    const b = trial('b', 6)
    const p = planChange(T, [a, b], null, { add: [{ kind: 'showcase_site', ref: 'a' }, { kind: 'showcase_site', ref: 'b' }] }, NOW)
    expect(p.cyclePaise).toBe(40000)
    expect(p.startAt).toBe(NOW + 3 * DAY)
  })

  it('does not bill a trial the owner did not choose', () => {
    const p = planChange(T, [trial('a', 3)], null, { add: [{ kind: 'ad_free', amountPaise: 50000 }] }, NOW)
    expect(p.kind).toBe('new')
    expect(p.cyclePaise).toBe(50000)
    expect(p.startAt).toBeNull()
  })

  it('starts a store at checkout with its add-ons, yearly at ten months', () => {
    const p = planChange(T, [], null, { add: [{ kind: 'store_plan', amountPaise: 299900 }, { kind: 'ad_free', amountPaise: 50000 }], interval: 'yearly', immediate: true }, NOW)
    expect(p.kind).toBe('new')
    expect(p.cyclePaise).toBe((299900 + 50000) * 10)
    expect(p.startAt).toBeNull()
    expect(p.methods).toEqual(['upi', 'card', 'emandate']) // UPI stays offered above the mandate limit (decision 12)
  })

  it('brings wallet-paid lines onto a subscription that starts now (the migration)', () => {
    const legacy = line({ status: 'legacy_wallet', legacyRef: 'ad_free:x:2026-12-01' })
    const p = planChange(T, [legacy, site('a', { status: 'legacy_wallet' })], null, { migrate: true, immediate: true }, NOW)
    expect(p.kind).toBe('new')
    expect(p.migrated).toHaveLength(2)
    expect(p.cyclePaise).toBe(70000)
    expect(p.startAt).toBeNull()
  })

  it('Pay now on a halted subscription replaces it at once', () => {
    const halted = sub({ status: 'halted', amountPaise: 50000 })
    const p = planChange(T, [line({ graceUntil: iso(NOW + 3 * DAY) })], halted, { immediate: true }, NOW)
    expect(p.kind).toBe('new')
    expect(p.replaceNow).toBe(true)
    expect(p.startAt).toBeNull()
    expect(p.cyclePaise).toBe(50000)
  })

  it('changes nothing when there is nothing to charge', () => {
    expect(planChange(T, [], null, {}, NOW).kind).toBe('unchanged')
  })
})

describe('planChange: changes to a paying subscription', () => {
  const cur = sub({ amountPaise: 299900 })

  it('an add-on is an increase: a replacement at cycle end plus the rest of this cycle upfront', () => {
    const p = planChange(T, [store()], cur, { add: [{ kind: 'ad_free', amountPaise: 50000 }] }, NOW)
    expect(p.kind).toBe('increase')
    expect(p.cyclePaise).toBe(349900)
    expect(p.upfrontPaise).toBe(25000)
    expect(p.startAt).toBe(NOW + 15 * DAY)
  })

  it('removing a paid line is a decrease at cycle end, with no refund now', () => {
    const cur2 = sub({ amountPaise: 349900 })
    const p = planChange(T, [store(), line()], cur2, { remove: [{ kind: 'ad_free' }] }, NOW)
    expect(p.kind).toBe('decrease')
    expect(p.removed[0]).toMatchObject({ status: 'ending', endsAt: iso(NOW + 15 * DAY) })
    expect(p.cyclePaise).toBe(299900)
    expect(p.upfrontPaise).toBe(0)
    expect(p.startAt).toBe(NOW + 15 * DAY)
  })

  it('removing the only line cancels at cycle end', () => {
    const p = planChange(T, [line()], sub(), { remove: [{ kind: 'ad_free' }] }, NOW)
    expect(p.kind).toBe('cancel')
  })

  it('a store downgrade lowers the plan price from cycle end', () => {
    const p = planChange(T, [store()], cur, { amounts: [{ kind: 'store_plan', amountPaise: 199900 }] }, NOW)
    expect(p.kind).toBe('decrease')
    expect(p.lowered[0].amountPaise).toBe(199900)
    expect(p.after[0]).toMatchObject({ amountPaise: 299900, nextAmountPaise: 199900, changesAt: iso(NOW + 15 * DAY) })
    expect(p.cyclePaise).toBe(199900)
  })

  it('a store upgrade raises the price once authorised, with the difference upfront', () => {
    const p = planChange(T, [store()], cur, { amounts: [{ kind: 'store_plan', amountPaise: 499900 }] }, NOW)
    expect(p.kind).toBe('increase')
    expect(p.raised[0].amountPaise).toBe(499900)
    expect(p.upfrontPaise).toBe(100000)
  })

  it('monthly to yearly is an increase even at the same price', () => {
    const p = planChange(T, [store()], cur, { interval: 'yearly' }, NOW)
    expect(p.kind).toBe('increase')
    expect(p.cyclePaise).toBe(2999000)
  })

  it('a store gets its first site free: it starts at once, nothing to approve (decision 9)', () => {
    const t = trial('a', 4)
    const p = planChange(T, [store(), t], cur, { add: [{ kind: 'showcase_site', ref: 'a' }] }, NOW)
    expect(p.kind).toBe('unchanged')
    expect(p.free.map(l => l.id)).toEqual([t.id])
  })

  it('a second site on a store is charged from its trial end', () => {
    const first = site('a', { subscriptionId: 'bs-cur' })
    const t = trial('b', 5)
    const p = planChange(T, [store(), first, t], cur, { add: [{ kind: 'showcase_site', ref: 'b' }] }, NOW)
    expect(p.kind).toBe('increase')
    expect(p.cyclePaise).toBe(299900 + 20000)
    // 10 of the 30 days left after the trial.
    expect(p.upfrontPaise).toBe(Math.round((20000 * 10) / 30))
  })

  it('a trial ending after the cycle end is charged from the next cycle, nothing upfront', () => {
    const t = trial('a', 20)
    const p = planChange(T, [line(), t], sub(), { add: [{ kind: 'showcase_site', ref: 'a' }] }, NOW)
    expect(p.kind).toBe('increase')
    expect(p.upfrontPaise).toBe(0)
    expect(p.cyclePaise).toBe(70000)
  })

  it('closing a store keeps its included site free until the plan ends, then charges it', () => {
    const p = planChange(T, [store(), site('a')], cur, { remove: [{ kind: 'store_plan' }] }, NOW)
    expect(p.kind).toBe('decrease')
    expect(p.cyclePaise).toBe(20000)
    expect(p.upfrontPaise).toBe(0)
  })

  it('a running trial taken off the bill goes back to waiting (it pauses at its end)', () => {
    const t = trial('a', 4, { subscriptionId: 'bs-cur' })
    const p = planChange(T, [line(), t], sub({ amountPaise: 70000 }), { remove: [{ kind: 'showcase_site', ref: 'a' }] }, NOW)
    expect(p.removed[0]).toMatchObject({ status: 'trial', subscriptionId: null })
    expect(p.kind).toBe('decrease')
  })

  it('languages taken out in their free days end at once; taken out with their site, they wait with it', () => {
    const langs = line({ kind: 'showcase_multilingual', ref: 'a', amountPaise: 9900, status: 'trial', trialEndsAt: iso(NOW + 4 * DAY), subscriptionId: 'bs-cur' })
    const lines = [trial('a', 4, { subscriptionId: 'bs-cur' }), langs]
    const alone = planChange(T, lines, sub({ amountPaise: 29900 }), { remove: [{ kind: 'showcase_multilingual', ref: 'a' }] }, NOW)
    expect(alone.removed).toEqual([expect.objectContaining({ kind: 'showcase_multilingual', status: 'ended', endsAt: iso(NOW) })])
    expect(alone.after.map(l => l.kind)).toEqual(['showcase_site'])
    const both = planChange(T, lines, sub({ amountPaise: 29900 }), { remove: [{ kind: 'showcase_site', ref: 'a' }, { kind: 'showcase_multilingual', ref: 'a' }] }, NOW)
    expect(both.removed.map(l => [l.kind, l.status, l.subscriptionId])).toEqual([
      ['showcase_site', 'trial', null],
      ['showcase_multilingual', 'trial', null],
    ])
  })

  it('keeps the lines of an earlier replacement still waiting for approval', () => {
    const waiting = line({ status: 'awaiting_payment', subscriptionId: 'bs-pending' })
    const p = planChange(T, [store(), waiting], cur, { add: [{ kind: 'messaging_addon', ref: 'both', amountPaise: 50000 }] }, NOW)
    expect(p.cyclePaise).toBe(299900 + 50000 + 50000)
    expect(p.upfrontPaise).toBe(50000)
  })

  it('an authorised subscription not charged yet ends its cycle at its start date', () => {
    const authorised = sub({ status: 'authenticated', currentStart: null, currentEnd: null, startAt: iso(NOW + 3 * DAY), amountPaise: 20000 })
    const p = planChange(T, [trial('a', 3, { subscriptionId: 'bs-cur' })], authorised, { add: [{ kind: 'ad_free', amountPaise: 50000 }] }, NOW)
    expect(p.kind).toBe('increase')
    expect(p.startAt).toBe(NOW + 3 * DAY)
    expect(p.upfrontPaise).toBe(5000)
  })
})

describe('planChange: a coupon’s prepaid months', () => {
  // Half off a ₹3,000 plan for 3 months, paid at once 30 days ago; the subscription's first charge is in 60 days.
  const first = { code: 'HALF', percentOff: 50, amountOffInr: null, plans: null, months: 3, planSlug: 'basic', periodMonths: 3, paise: 450000, offPaise: 450000, monthlyPaise: 300000 }
  const prepaid = (o = {}) =>
    sub({ status: 'authenticated', currentStart: null, currentEnd: null, startAt: iso(NOW + 60 * DAY), amountPaise: 300000, coupon: { codes: ['HALF'], first, startedAt: iso(NOW - 30 * DAY) }, ...o })
  const plan = () => store({ amountPaise: 300000, subscriptionId: 'bs-cur' })
  const move = (amountPaise: number, slug: string) => ({ amounts: [{ kind: 'store_plan' as const, amountPaise }], pendingChange: { plan: { slug, interval: 'monthly' as const } } })

  it('an upgrade pays the difference at the coupon’s prices for the rest of them, once; the new price starts after them', () => {
    const p = planChange(T, [plan()], prepaid(), move(500000, 'growth'), NOW)
    expect(p.kind).toBe('increase')
    expect(p.startAt).toBe(NOW + 60 * DAY)
    // Three months at half price: ₹4,500 → ₹7,500, and 60 of the 90 days are left: ₹2,000.
    expect(p.upfrontPaise).toBe(200000)
    expect(p.cyclePaise).toBe(500000)
  })

  it('a plan the coupon is not for pays its full price for the rest of them', () => {
    const only = prepaid({ coupon: { codes: ['HALF'], first: { ...first, plans: ['basic'] }, startedAt: iso(NOW - 30 * DAY) } })
    // ₹4,500 → ₹15,000 over the three months, two thirds of it left.
    expect(planChange(T, [plan()], only, move(500000, 'growth'), NOW).upfrontPaise).toBe(700000)
  })

  it('a replacement made during them keeps reckoning over them', () => {
    const replacement = sub({ id: 'bs-rep', status: 'authenticated', currentStart: null, currentEnd: null, startAt: iso(NOW + 60 * DAY), amountPaise: 500000, coupon: { codes: [], first: null, prepaid: { ...first, planSlug: 'growth', from: iso(NOW - 30 * DAY), until: iso(NOW + 60 * DAY) } } })
    const p = planChange(T, [store({ amountPaise: 500000, subscriptionId: 'bs-rep' })], replacement, move(600000, 'pro'), NOW)
    expect(p.startAt).toBe(NOW + 60 * DAY)
    expect(p.upfrontPaise).toBe(100000)
  })

  it('a downgrade starts when they end, nothing paid back', () => {
    const p = planChange(T, [plan()], prepaid(), move(200000, 'starter'), NOW)
    expect(p.kind).toBe('decrease')
    expect(p.startAt).toBe(NOW + 60 * DAY)
    expect(p.upfrontPaise).toBe(0)
    expect(p.lowered[0]).toMatchObject({ amountPaise: 200000, line: { changesAt: iso(NOW + 60 * DAY) } })
  })

  it('once they are over, a change reckons over the ordinary cycle again', () => {
    const over = prepaid({ status: 'active', startAt: iso(NOW - 15 * DAY), currentStart: iso(NOW - 15 * DAY), currentEnd: iso(NOW + 15 * DAY) })
    expect(planChange(T, [plan()], over, move(500000, 'growth'), NOW).upfrontPaise).toBe(100000)
  })
})

describe('isPaying', () => {
  it('is true for authenticated, active and pending subscriptions only', () => {
    expect(isPaying(sub({ status: 'authenticated' }))).toBe(true)
    expect(isPaying(sub({ status: 'pending' }))).toBe(true)
    expect(isPaying(sub({ status: 'created' }))).toBe(false)
    expect(isPaying(sub({ status: 'halted' }))).toBe(false)
    expect(isPaying(null)).toBe(false)
  })
})

const row = (l: any) => ({
  id: l.id, tenant_id: l.tenantId, kind: l.kind, ref: l.ref, amount_paise: l.amountPaise, currency: l.currency, status: l.status, subscription_id: l.subscriptionId,
  next_amount_paise: l.nextAmountPaise, changes_at: l.changesAt, trial_ends_at: l.trialEndsAt, ends_at: l.endsAt, grace_until: l.graceUntil,
  legacy_ref: l.legacyRef, last_notice: l.lastNotice, created_at: l.createdAt,
})
const subRow = (s: any) => ({
  id: s.id, tenant_id: s.tenantId, razorpay_subscription_id: s.razorpaySubscriptionId, status: s.status, is_current: s.isCurrent,
  billing_interval: s.interval, amount_paise: s.amountPaise, upfront_paise: s.upfrontPaise, lines: s.lines, current_start: s.currentStart,
  current_end: s.currentEnd, start_at: s.startAt, created_at: s.createdAt, currency: s.currency, inr_rate: s.inrRate,
})

describe('applyChange', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    db.calls = []
    db.lines = []
    db.current = null
    db.failInsert = false
    prices.storeMoney.mockResolvedValue(rupees('india'))
    rz.createBillingSubscription.mockResolvedValue({ subscriptionId: 'sub_new', shortUrl: 'https://rzp.io/i/new', planId: 'plan_x' })
    rz.cancelSubscription.mockResolvedValue({ status: 'cancelled', endsAt: null })
  })

  it('an increase creates a replacement that is not current yet and cancels nothing (section 1 bug)', async () => {
    db.lines = [row(store())]
    db.current = subRow(sub({ amountPaise: 299900, currentStart: iso(Date.now() - 15 * DAY), currentEnd: iso(Date.now() + 15 * DAY) }))
    const r = await applyChange(T, { add: [{ kind: 'ad_free' }] }, { email: 'o@x.in' })
    expect(r.status).toBe('checkout')
    const opts = rz.createBillingSubscription.mock.calls[0][0]
    expect(opts.amountPaise).toBe(349900)
    expect(opts.upfrontPaise).toBeGreaterThan(0)
    expect(opts.startAt).toBe(Math.floor(Date.parse(db.current.current_end) / 1000))
    const insert = db.calls.find(c => c.sql.includes('INSERT INTO billing_subscriptions'))!
    expect(insert.params[5]).toBe(false) // is_current
    expect(insert.params[11]).toBe('bs-cur') // replaces_id
    expect(JSON.parse(insert.params[10])).toEqual({})
    expect(db.calls.some(c => c.sql.includes("INSERT INTO razorpay_subscription_index") && c.params.includes('sub_new'))).toBe(true)
    expect(rz.cancelSubscription).not.toHaveBeenCalled()
  })

  it('a first subscription is current at once and mirrored for a store', async () => {
    const r = await applyChange(T, { add: [{ kind: 'store_plan', amountPaise: 299900 }], immediate: true }, { email: 'o@x.in' })
    expect(r.status).toBe('checkout')
    const insert = db.calls.find(c => c.sql.includes('INSERT INTO billing_subscriptions'))!
    expect(insert.params[5]).toBe(true)
    expect(db.calls.some(c => c.sql.startsWith('UPDATE tenants SET razorpay_subscription_id') && c.params[1] === 'sub_new')).toBe(true)
  })

  it('cancels the Razorpay subscription it just made when the database write fails', async () => {
    db.failInsert = true
    await expect(applyChange(T, { add: [{ kind: 'ad_free' }] }, { email: 'o@x.in' })).rejects.toThrow('db down')
    expect(rz.cancelSubscription).toHaveBeenCalledWith('sub_new', { cancelAtCycleEnd: false })
    expect(db.calls.some(c => c.sql === 'ROLLBACK')).toBe(true)
  })

  it('asks a store abroad for no money while cards from abroad are off, and takes them once they are on', async () => {
    const start = () => applyChange(T, { add: [{ kind: 'store_plan', amountPaise: 299900 }], immediate: true }, { email: 'o@x.de' })
    prices.storeMoney.mockResolvedValue(rupees('ask'))
    await expect(start()).rejects.toBeInstanceOf(PaymentAbroadOff)
    expect(rz.createBillingSubscription).not.toHaveBeenCalled()
    expect(db.calls.some(c => /^(INSERT|UPDATE)/.test(c.sql))).toBe(false)

    prices.storeMoney.mockResolvedValue(rupees('card'))
    expect((await start()).status).toBe('checkout')
    expect(rz.createBillingSubscription.mock.calls[0][0]).toMatchObject({ amountPaise: 299900, currency: 'INR' })
  })

  it('a store abroad may still take something off its bill while cards are off', async () => {
    prices.storeMoney.mockResolvedValue(rupees('ask'))
    db.lines = [row(store()), row(line())]
    db.current = subRow(sub({ amountPaise: 349900, currentStart: iso(Date.now() - 15 * DAY), currentEnd: iso(Date.now() + 15 * DAY) }))
    expect((await applyChange(T, { remove: [{ kind: 'ad_free' }] }, { email: 'o@x.de' })).status).toBe('scheduled')
  })

  it('removing everything cancels at cycle end', async () => {
    db.lines = [row(line())]
    db.current = subRow(sub({ currentStart: iso(Date.now() - 15 * DAY), currentEnd: iso(Date.now() + 15 * DAY) }))
    const r = await applyChange(T, { remove: [{ kind: 'ad_free' }] }, { email: 'o@x.in' })
    expect(r.status).toBe('cancelled')
    expect(rz.cancelSubscription).toHaveBeenCalledWith('sub_cur', { cancelAtCycleEnd: true })
    expect(rz.createBillingSubscription).not.toHaveBeenCalled()
  })
})

describe("applyChange in the store's own currency", () => {
  const payer = { email: 'o@example.com' }
  const mixed = (want: string, got: string) => ({ name: 'MixedCurrency', want, got })
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    db.calls = []
    db.lines = []
    db.current = null
    db.failInsert = false
    prices.storeMoney.mockResolvedValue(dollars())
    rz.createBillingSubscription.mockResolvedValue({ subscriptionId: 'sub_new', shortUrl: 'https://rzp.io/i/new', planId: 'plan_x' })
    rz.cancelSubscription.mockResolvedValue({ status: 'cancelled', endsAt: null })
  })

  it("charges a first bill in dollars at the version's prices, noting the version for its first payment to fix", async () => {
    const r = await applyChange(T, { add: [{ kind: 'store_plan', inrMonth: 2999 }, { kind: 'ad_free' }], immediate: true }, payer)
    expect(r.status).toBe('checkout')
    // $39.99 for the plan (₹2,999 at 0.0132 a rupee), $6.99 ad-free (₹500): one bill in cents.
    expect(rz.createBillingSubscription.mock.calls[0][0]).toMatchObject({ amountPaise: 3999 + 699, currency: 'USD', notes: { billing: '1', price_set_id: 'set-us' } })
    if (r.status === 'checkout') expect(r.quote).toMatchObject({ currency: 'USD', monthlyPaise: 4698 })
    const insert = db.calls.find(c => c.sql.includes('INSERT INTO billing_subscriptions'))!
    expect(insert.params.slice(14, 16)).toEqual(['USD', 1 / 0.012])
    expect(prices.fixTenantPrices).not.toHaveBeenCalled()
    expect(wallet.setWalletRate).not.toHaveBeenCalled()
    expect(db.calls.filter(c => c.sql.includes('INSERT INTO billing_lines')).map(c => [c.params[1], c.params[3], c.params[8]])).toEqual([
      ['store_plan', 3999, 'USD'],
      ['ad_free', 699, 'USD'],
    ])
  })

  it("prices an unpaid rupee trial in dollars when it joins the bill, at the site's own price", async () => {
    db.lines = [row(trial('site-1', 3))]
    await applyChange(T, { add: [{ kind: 'showcase_site', ref: 'site-1' }] }, payer)
    expect(rz.createBillingSubscription.mock.calls[0][0]).toMatchObject({ amountPaise: 499, currency: 'USD' })
    const patch = db.calls.find(c => c.sql.startsWith('UPDATE billing_lines SET amount_paise'))!
    expect(patch.params.slice(1)).toEqual([499, null, 'USD'])
  })

  it('refuses and logs a bill that would add up two currencies', async () => {
    db.lines = [row(line({ kind: 'ad_free', status: 'active' }))]
    await expect(applyChange(T, { add: [{ kind: 'messaging_addon', ref: 'both' }] }, payer)).rejects.toMatchObject(mixed('USD', 'INR'))
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(`[billing] ${T}: `))

    db.lines = [row(store())]
    db.current = subRow(sub({ amountPaise: 299900, currentStart: iso(Date.now() - 15 * DAY), currentEnd: iso(Date.now() + 15 * DAY) }))
    await expect(applyChange(T, { add: [{ kind: 'ad_free' }] }, payer)).rejects.toMatchObject(mixed('USD', 'INR'))
    expect(rz.createBillingSubscription).not.toHaveBeenCalled()
    expect(db.calls.some(c => /^(INSERT|UPDATE)/.test(c.sql))).toBe(false)
  })

  it('takes nothing new in a currency unticked after the store subscribed, but lets it pay less', async () => {
    prices.storeMoney.mockResolvedValue(dollars({ chargeable: false, subscribed: 'USD' }))
    db.lines = [row(store({ amountPaise: 3999, currency: 'USD' })), row(line({ amountPaise: 699, currency: 'USD' }))]
    db.current = subRow(sub({ amountPaise: 4698, currency: 'USD', inrRate: 1 / 0.012, currentStart: iso(Date.now() - 15 * DAY), currentEnd: iso(Date.now() + 15 * DAY) }))
    await expect(applyChange(T, { add: [{ kind: 'messaging_addon', ref: 'both' }] }, payer)).rejects.toBeInstanceOf(CurrencyNotCharged)
    expect(rz.createBillingSubscription).not.toHaveBeenCalled()

    expect((await applyChange(T, { remove: [{ kind: 'ad_free' }] }, payer)).status).toBe('scheduled')
    expect(rz.createBillingSubscription.mock.calls[0][0]).toMatchObject({ amountPaise: 3999, currency: 'USD' })
    expect(prices.fixTenantPrices).not.toHaveBeenCalled()
  })

  it('refuses a bill in dollars whose terms have no version, a lower one too; a replacement keeps the rate it replaces', async () => {
    db.lines = [row(store({ amountPaise: 3999, currency: 'USD' })), row(line({ amountPaise: 699, currency: 'USD' }))]
    db.current = subRow(sub({ amountPaise: 4698, currency: 'USD', inrRate: 80, currentStart: iso(Date.now() - 15 * DAY), currentEnd: iso(Date.now() + 15 * DAY) }))
    prices.storeMoney.mockResolvedValue({ ...dollars(), terms: storeTermsOf({ india: false, switchOn: true, ticked: ['INR', 'USD'], fixed: null, live: null, subscribed: 'USD' }) })
    await expect(applyChange(T, { remove: [{ kind: 'ad_free' }] }, payer)).rejects.toBeInstanceOf(NoPriceVersion)
    await expect(applyChange(T, { add: [{ kind: 'messaging_addon', ref: 'both' }] }, payer)).rejects.toBeInstanceOf(NoPriceVersion)
    expect(rz.createBillingSubscription).not.toHaveBeenCalled()

    prices.storeMoney.mockResolvedValue(dollars())
    expect((await applyChange(T, { remove: [{ kind: 'ad_free' }] }, payer)).status).toBe('scheduled')
    const insert = db.calls.find(c => c.sql.includes('INSERT INTO billing_subscriptions'))!
    expect(insert.params.slice(14, 16)).toEqual(['USD', 80])
  })

  it('gives new lines the currency of the bill they are planned on', () => {
    const p = planChange(T, [], null, { add: [{ kind: 'ad_free', amountPaise: 699 }], currency: 'USD', immediate: true }, NOW)
    expect(p.added.map(l => [l.currency, l.amountPaise])).toEqual([['USD', 699]])
    expect(planChange(T, [], null, { add: [{ kind: 'ad_free', amountPaise: 50000 }], immediate: true }, NOW).added[0].currency).toBe('INR')
  })
})
