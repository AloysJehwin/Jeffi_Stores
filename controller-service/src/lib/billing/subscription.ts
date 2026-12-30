import 'server-only'
import type { PoolClient } from 'pg'
import { controlPlanePool } from '@/lib/tenant-registry'
import {
  cancelSubscription,
  createBillingSubscription,
  getSubscription,
  centralRazorpayMode,
  type BillingInterval,
} from '@controller/lib/payments/razorpay-subscriptions'
import {
  cyclePaise,
  DAY_MS,
  effectivePaise,
  listLines,
  listPricePaise,
  monthlyTotal,
  openLine,
  patchLine,
  paymentMethodsFor,
  prorationPaise,
  releaseUnstartedLines,
  sameLine,
  snapshot,
  type BillingLine,
  type LineKind,
  type LineStatus,
  type OnBill,
  type PaymentMethod,
  type SnapshotLine,
  STORE_ONLY,
} from './lines'
import { extendEntitlements } from './entitlements'
import { periodPaise, prepaidPeriod, type LineCoupon, type SubscriptionCoupon } from './coupon-math'
import { CouponHoldLost, firstCheckoutCoupons, type CheckoutCoupons } from './coupons'
export { CouponHoldLost }
import { holdBenefit, releaseBenefits } from '@controller/lib/platform-coupons/claims'
import { storeMoney, type StoreMoney } from '@controller/lib/region/country-prices'
import { RUPEE } from '@jeffi/pricing'
import { billRefusal, couponsApply, lineMinor, logRefusal, rebill, specSize, storePlanKey, type PlanKey } from './currency'

// One Razorpay subscription per workspace, its amount the sum of its lines (infra/docs/plans/SUBSCRIPTION_BILLING_PLAN.md).
// Razorpay rejects subscriptions.update for UPI and eMandate, so every change of amount is a replacement: a new
// subscription starting at the old one's current_end (the billing date doesn't move). An increase collects the
// difference for the rest of the cycle upfront and takes effect at the replacement's authentication (webhook.ts); a
// decrease takes effect at cycle end with no mid-cycle refund. Nothing is cancelled before the owner authorises.
// A subscription charges one currency, the store's (currency.ts); its …Paise amounts count that currency's smallest unit.

export interface PendingChange {
  /** Store plan move applied when the replacement takes effect. */
  plan?: { slug: string; interval: BillingInterval }
  spec?: unknown
  applyMode?: 'window' | 'now'
  /** Line prices raised by this change (an increase only applies once authorised). */
  amounts?: { kind: LineKind; ref: string; amountPaise: number }[]
  /** Pay now on a halted subscription: the old one is cancelled at once, not at cycle end. */
  replaceNow?: boolean
  ownerId?: string | null
}

export interface BillingSubscription {
  id: string
  tenantId: string
  razorpaySubscriptionId: string
  razorpayPlanId: string | null
  mode: 'test' | 'live'
  status: string
  isCurrent: boolean
  interval: BillingInterval
  /** amountPaise and upfrontPaise count the smallest unit of `currency` (ISO 4217); inrRate is rupees per unit. */
  amountPaise: number
  upfrontPaise: number
  currency: string
  inrRate: number
  lines: SnapshotLine[]
  pendingChange: PendingChange | null
  paymentMethod: string | null
  replacesId: string | null
  startAt: string | null
  currentStart: string | null
  currentEnd: string | null
  graceUntil: string | null
  lastEventAt: string | null
  checkoutUrl: string | null
  createdAt: string
  coupon?: SubscriptionCoupon | null
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

export function toSubscription(r: Record<string, any>): BillingSubscription {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    razorpaySubscriptionId: r.razorpay_subscription_id,
    razorpayPlanId: r.razorpay_plan_id ?? null,
    mode: r.mode === 'test' ? 'test' : 'live',
    status: r.status,
    isCurrent: !!r.is_current,
    interval: r.billing_interval === 'yearly' ? 'yearly' : 'monthly',
    amountPaise: Number(r.amount_paise),
    upfrontPaise: Number(r.upfront_paise ?? 0),
    currency: r.currency ? String(r.currency).trim() : 'INR',
    inrRate: Number(r.inr_rate ?? 1) || 1,
    lines: Array.isArray(r.lines) ? r.lines : [],
    pendingChange: r.pending_change ?? null,
    paymentMethod: r.payment_method ?? null,
    replacesId: r.replaces_id ?? null,
    startAt: iso(r.start_at),
    currentStart: iso(r.current_start),
    currentEnd: iso(r.current_end),
    graceUntil: iso(r.grace_until),
    lastEventAt: iso(r.last_event_at),
    checkoutUrl: r.checkout_url ?? null,
    createdAt: iso(r.created_at)!,
    coupon: r.coupon ?? null,
  }
}

type Q = Pick<PoolClient, 'query'>
const q = (c?: Q): Q => c ?? controlPlanePool()

export async function currentSubscription(tenantId: string, client?: Q): Promise<BillingSubscription | null> {
  const r = await q(client).query(`SELECT * FROM billing_subscriptions WHERE tenant_id = $1 AND is_current`, [tenantId])
  return r.rows[0] ? toSubscription(r.rows[0]) : null
}

export async function subscriptionByRazorpayId(rzpId: string, client?: Q): Promise<BillingSubscription | null> {
  const r = await q(client).query(`SELECT * FROM billing_subscriptions WHERE razorpay_subscription_id = $1`, [rzpId])
  return r.rows[0] ? toSubscription(r.rows[0]) : null
}

export async function getBillingSubscription(id: string, client?: Q): Promise<BillingSubscription | null> {
  const r = await q(client).query(`SELECT * FROM billing_subscriptions WHERE id = $1`, [id])
  return r.rows[0] ? toSubscription(r.rows[0]) : null
}

/** A replacement still waiting for the owner (not current yet). */
export async function pendingReplacement(tenantId: string, client?: Q): Promise<BillingSubscription | null> {
  const r = await q(client).query(
    `SELECT * FROM billing_subscriptions WHERE tenant_id = $1 AND NOT is_current AND status = 'created' AND replaces_id IS NOT NULL
      ORDER BY created_at DESC LIMIT 1`,
    [tenantId]
  )
  return r.rows[0] ? toSubscription(r.rows[0]) : null
}

export async function listSubscriptions(tenantId: string, limit = 20): Promise<BillingSubscription[]> {
  const r = await controlPlanePool().query(`SELECT * FROM billing_subscriptions WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2`, [tenantId, limit])
  return r.rows.map(toSubscription)
}

/** A subscription the workspace is paying on (not waiting for a first checkout, not halted or ended). */
export const isPaying = (s: BillingSubscription | null) => !!s && ['authenticated', 'active', 'pending'].includes(s.status)

// ── Planning a change (pure) ─────────────────────────────────────────────────

/** A line's monthly price: in the bill's currency, or the Indian list's rupees with the plan size they are for. */
export interface LinePrice {
  amountPaise?: number
  inrMonth?: number
  plan?: PlanKey
}
export interface LineInput extends LinePrice {
  kind: LineKind
  ref?: string
  trialEndsAt?: string | null
}
export type LineRef = { kind: LineKind; ref?: string }

export interface Change {
  add?: LineInput[]
  remove?: LineRef[]
  /** A new monthly price for an open line (a store plan or server change). */
  amounts?: (LineRef & LinePrice)[]
  /** What the bill counts in (the store's currency); new lines take it. Rupees when not set. */
  currency?: string
  interval?: BillingInterval
  pendingChange?: PendingChange
  /** Start now rather than at the current cycle end (a first subscription always does). */
  immediate?: boolean
  /** Bring legacy_wallet lines onto the subscription (the migration). */
  migrate?: boolean
  /** A store's first checkout: the owner's coupons for what it charges are held with it (coupons.ts). */
  firstCoupons?: boolean
}

export type ChangeKind = 'new' | 'increase' | 'decrease' | 'cancel' | 'unchanged'

export interface PlannedChange {
  kind: ChangeKind
  interval: BillingInterval
  /** The lines after the change, as stored or to be stored ('new:' ids are not stored yet). */
  after: BillingLine[]
  added: BillingLine[]
  removed: BillingLine[]
  /** Lines whose price goes down at cycle end. */
  lowered: { line: BillingLine; amountPaise: number }[]
  /** Lines whose price goes up once the new subscription is authorised. */
  raised: { line: BillingLine; amountPaise: number }[]
  /** Lines not yet paid on a subscription whose price changes now. */
  repriced: { line: BillingLine; amountPaise: number }[]
  /** Ending lines kept after all. */
  restored: BillingLine[]
  /** Trials the new subscription covers from their end. */
  covered: BillingLine[]
  /** Legacy wallet lines brought onto the subscription. */
  migrated: BillingLine[]
  /** Added or covered lines that cost nothing (the store's included site): they start at once. */
  free: BillingLine[]
  /** Which lines the new amount charges for, and the time it is priced at. */
  onBill: OnBill
  at: number
  beforeCyclePaise: number
  monthlyPaise: number
  cyclePaise: number
  upfrontPaise: number
  /** Unix ms of the first charge, null = at authorisation. */
  startAt: number | null
  replaceNow: boolean
  methods: PaymentMethod[]
}

const ms = (v: string | null) => (v ? Date.parse(v) : null)
/** Razorpay wants start_at comfortably in the future. */
const MIN_START_AHEAD_MS = 3_600_000

/**
 * What a change does to a workspace's bill. `current` is the subscription it is billed on (null when none).
 * Prices for added lines must already be set (amountPaise). A trial is on the bill only when the owner chose it
 * (covered or added here, or already on the paying subscription); an ending line is never on the new amount but
 * still runs (and keeps the store's included site free) for the rest of the cycle.
 */
export function planChange(tenantId: string, lines: readonly BillingLine[], current: BillingSubscription | null, change: Change, now = Date.now()): PlannedChange {
  const paying = isPaying(current)
  const interval: BillingInterval = change.interval ?? current?.interval ?? 'monthly'
  let cycleEnd = paying ? ms(current!.currentEnd) : null
  let cycleStart = paying ? ms(current!.currentStart) : null
  // A coupon's prepaid months: the change reckons over them, at the coupon's prices.
  const prepaid = paying ? prepaidPeriod(current!, now) : null
  if (prepaid) {
    cycleStart = prepaid.from
    cycleEnd = prepaid.until
  }
  // Authorised but not charged yet (a trial start, or a replacement waiting for its start): its first charge ends the cycle.
  else if (paying && !(cycleEnd != null && cycleEnd > now) && (ms(current!.startAt) ?? 0) > now) {
    cycleEnd = ms(current!.startAt)!
    cycleStart = cycleEnd - (current!.interval === 'yearly' ? 365 : 30) * DAY_MS
  }
  const knownCycle = cycleEnd != null && cycleStart != null && cycleEnd > now
  const nowIso = new Date(now).toISOString()
  const halted = current?.status === 'halted'

  const onCurrent = (l: BillingLine) =>
    paying && (l.status === 'active' || l.status === 'ending' || ((l.status === 'trial' || l.status === 'awaiting_payment') && l.subscriptionId === current!.id))
  const before = lines.filter(onCurrent)

  const after: BillingLine[] = lines.map(l => ({ ...l }))
  const added: BillingLine[] = []
  const removed: BillingLine[] = []
  const lowered: PlannedChange['lowered'] = []
  const raised: PlannedChange['raised'] = []
  const repriced: PlannedChange['repriced'] = []
  const restored: BillingLine[] = []
  const covered: BillingLine[] = []
  const migrated: BillingLine[] = []
  const find = (r: LineRef) => after.find(l => sameLine(l, r) && l.status !== 'ended')
  const wasOnCurrent = new Set(after.filter(onCurrent).map(l => l.id))

  for (const r of change.remove ?? []) {
    const l = find(r)
    if (!l) continue
    removed.push(l)
    const trialLeft = l.status === 'trial' && (ms(l.trialEndsAt) ?? 0) > now
    // Languages taken out in their free days never charged: they end at once (taken out with their site, they run out with it).
    const siteToo = (change.remove ?? []).some(x => x.kind === 'showcase_site' && (x.ref ?? '') === l.ref)
    if (trialLeft && l.kind === 'showcase_multilingual' && !siteToo) Object.assign(l, { status: 'ended' as LineStatus, endsAt: nowIso })
    // A running trial just leaves the bill (it pauses at its end); a paid line runs to the end of the cycle.
    else if (trialLeft) Object.assign(l, { subscriptionId: null })
    else if (wasOnCurrent.has(l.id)) Object.assign(l, { status: 'ending' as LineStatus, endsAt: knownCycle ? new Date(cycleEnd!).toISOString() : null })
    else Object.assign(l, { status: 'ended' as LineStatus, endsAt: nowIso })
  }

  for (const a of change.add ?? []) {
    const existing = find(a)
    if (existing) {
      if (existing.status === 'ending') restored.push(Object.assign(existing, { status: 'active' as LineStatus, endsAt: null }))
      else if (existing.status === 'legacy_wallet') migrated.push(Object.assign(existing, { status: 'awaiting_payment' as LineStatus }))
      else if (existing.status === 'trial' && !wasOnCurrent.has(existing.id) && !removed.includes(existing)) covered.push(existing)
      continue
    }
    const trial = a.trialEndsAt && Date.parse(a.trialEndsAt) > now ? a.trialEndsAt : null
    const line: BillingLine = {
      id: `new:${a.kind}:${a.ref ?? ''}`,
      tenantId,
      kind: a.kind,
      ref: a.ref ?? '',
      amountPaise: Math.round(a.amountPaise ?? 0),
      currency: change.currency ?? RUPEE,
      status: trial ? 'trial' : 'awaiting_payment',
      subscriptionId: null,
      nextAmountPaise: null,
      changesAt: null,
      trialEndsAt: trial,
      endsAt: null,
      graceUntil: null,
      legacyRef: null,
      lastNotice: null,
      createdAt: nowIso,
    }
    after.push(line)
    added.push(line)
  }

  if (change.migrate) for (const l of after) if (l.status === 'legacy_wallet') migrated.push(Object.assign(l, { status: 'awaiting_payment' as LineStatus }))

  for (const c of change.amounts ?? []) {
    const l = find(c)
    if (!l || c.amountPaise == null) continue
    const amount = Math.round(c.amountPaise)
    if (amount === l.amountPaise && l.nextAmountPaise == null) continue
    if (wasOnCurrent.has(l.id) && knownCycle && amount < l.amountPaise) {
      Object.assign(l, { nextAmountPaise: amount, changesAt: new Date(cycleEnd!).toISOString() })
      lowered.push({ line: l, amountPaise: amount })
    } else {
      ;(wasOnCurrent.has(l.id) ? raised : repriced).push({ line: l, amountPaise: amount })
      Object.assign(l, { amountPaise: amount, nextAmountPaise: null, changesAt: null })
    }
  }

  const chosen = new Set([...covered, ...added].map(l => l.id))
  const onBill: OnBill = l =>
    l.status === 'active' || l.status === 'awaiting_payment' || (l.status === 'trial' && (chosen.has(l.id) || (wasOnCurrent.has(l.id) && !removed.includes(l))))
  // The rest of the current cycle: ending lines still run.
  const during: OnBill = (l, t) => onBill(l, t) || (l.status === 'ending' && (ms(l.endsAt) ?? Infinity) > t)
  const wasOn: OnBill = l => wasOnCurrent.has(l.id)

  const live = after.filter(l => l.status !== 'ended')
  const charged = live.filter(l => onBill(l, now) && l.status !== 'trial')
  const trialEnds = live.filter(l => l.status === 'trial' && onBill(l, now)).map(l => ms(l.trialEndsAt)!).filter(t => t > now)
  // A first subscription starts now, or when the earliest chosen trial ends if nothing else is charged yet.
  const trialStart = !paying && !change.immediate && !halted && !charged.length && trialEnds.length ? Math.min(...trialEnds) : null
  const at = knownCycle ? cycleEnd! : (trialStart ?? now)
  const monthly = monthlyTotal(live, at, onBill)
  const cycle = cyclePaise(monthly, interval)
  const beforeCycle = paying ? current!.amountPaise : 0

  let upfront = 0
  if (paying && knownCycle && !change.immediate) {
    for (const l of live.filter(x => during(x, now))) {
      const was = before.find(b => sameLine(b, l))
      const from = Math.max(now, ms(l.trialEndsAt) ?? now)
      if (prepaid) {
        // The difference of the whole prepaid period's price (the plan's with the coupon, which follows its price), for what is left of it.
        const priced = (x: BillingLine, all: readonly BillingLine[], on: OnBill, slug?: string | null) =>
          periodPaise({ interval: current!.interval, monthlyPaise: effectivePaise(x, all, now, on), months: prepaid.terms.months, terms: x.kind === 'store_plan' ? prepaid.terms : null, planSlug: slug })
        const delta = priced(l, live, during, change.pendingChange?.plan?.slug) - (was ? priced(was, before, wasOn) : 0)
        const left = Math.min(Math.max(cycleEnd! - from, 0), cycleEnd! - cycleStart!)
        if (delta > 0) upfront += Math.round((delta * left) / (cycleEnd! - cycleStart!))
        continue
      }
      const delta = effectivePaise(l, live, now, during) - (was ? effectivePaise(was, before, now, wasOn) : 0)
      if (delta <= 0) continue
      upfront += prorationPaise({ monthlyDeltaPaise: delta, interval: current!.interval, from, cycleStart: cycleStart!, cycleEnd: cycleEnd! })
    }
  }

  const changed =
    added.length + removed.length + lowered.length + raised.length + repriced.length + restored.length + covered.length + migrated.length > 0 ||
    interval !== (current?.interval ?? interval)
  let kind: ChangeKind
  if (!paying) kind = cycle > 0 && (changed || halted || !!change.immediate || !current) ? 'new' : 'unchanged'
  else if (cycle === 0) kind = beforeCycle > 0 ? 'cancel' : 'unchanged'
  else if (upfront > 0 || cycle > beforeCycle || (interval === 'yearly' && current!.interval === 'monthly')) kind = 'increase'
  else if (cycle < beforeCycle || (interval === 'monthly' && current!.interval === 'yearly')) kind = 'decrease'
  else kind = 'unchanged'

  let startAt: number | null = null
  if (kind === 'new') startAt = trialStart != null && trialStart - now > MIN_START_AHEAD_MS ? trialStart : null
  else if ((kind === 'increase' || kind === 'decrease') && !change.immediate) startAt = knownCycle ? cycleEnd : null

  const free = [...added, ...covered, ...migrated].filter(l => onBill(l, at) && effectivePaise(l, live, at, onBill) === 0)

  return {
    kind,
    interval,
    after: live,
    added,
    removed,
    lowered,
    raised,
    repriced,
    restored,
    covered,
    migrated,
    free,
    onBill,
    at: startAt ?? at,
    beforeCyclePaise: beforeCycle,
    monthlyPaise: monthly,
    cyclePaise: cycle,
    upfrontPaise: kind === 'increase' ? upfront : 0,
    startAt,
    replaceNow: halted || (!!change.immediate && paying),
    methods: paymentMethodsFor(),
  }
}

// ── Quotes and changes ───────────────────────────────────────────────────────

export interface Quote {
  kind: ChangeKind
  interval: BillingInterval
  /** What every amount here counts in (ISO 4217, smallest unit). */
  currency: string
  lines: SnapshotLine[]
  monthlyPaise: number
  cyclePaise: number
  beforeCyclePaise: number
  upfrontPaise: number
  startAt: string | null
  methods: PaymentMethod[]
  current: { id: string; status: string; currentEnd: string | null } | null
}

/** Every added line and new price in the bill's currency: a rupee price becomes the store's, a missing one its list price. */
async function priced(tenantId: string, change: Change, m: StoreMoney): Promise<Change> {
  const minor = async (x: LineInput | (LineRef & LinePrice)) =>
    x.amountPaise ?? (x.inrMonth != null ? lineMinor(m, x.kind, x.inrMonth, x.plan ?? null) : await listPricePaise(x.kind, tenantId, m))
  const add = await Promise.all((change.add ?? []).map(async a => ({ ...a, amountPaise: await minor(a) })))
  const amounts = change.amounts && (await Promise.all(change.amounts.filter(a => a.amountPaise != null || a.inrMonth != null).map(async a => ({ ...a, amountPaise: await minor(a) }))))
  return { ...change, add, ...(amounts ? { amounts } : {}), currency: m.terms.currency }
}

/** Fills a paying subscription's current cycle from Razorpay when it isn't known yet (a backfilled one). */
async function withCycle(sub: BillingSubscription | null): Promise<BillingSubscription | null> {
  if (!sub || !isPaying(sub) || (sub.currentEnd && Date.parse(sub.currentEnd) > Date.now())) return sub
  // Not charged yet: its start date ends the cycle (planChange).
  if (sub.startAt && Date.parse(sub.startAt) > Date.now()) return sub
  const rz = await getSubscription(sub.razorpaySubscriptionId).catch(() => null)
  if (!rz?.current_end) return sub
  const start = rz.current_start ? new Date(rz.current_start * 1000).toISOString() : null
  const end = new Date(rz.current_end * 1000).toISOString()
  await controlPlanePool().query(`UPDATE billing_subscriptions SET current_start = $2, current_end = $3, updated_at = now() WHERE id = $1`, [sub.id, start, end])
  return { ...sub, currentStart: start, currentEnd: end }
}

/** The workspace as the change sees it: its lines (unpaid rupee lines repriced for a bill in another currency), its bill. */
async function load(tenantId: string, change: Change) {
  const m = await storeMoney(tenantId)
  const [stored, current, full] = await Promise.all([listLines(tenantId), currentSubscription(tenantId).then(withCycle), priced(tenantId, change, m)])
  const plan = stored.some(l => l.currency !== m.terms.currency && l.kind === 'store_plan') ? await storePlanKey(tenantId) : null
  const lines = stored.map(l => rebill(l, m, plan))
  return { lines, current, change: full, m, rebilled: lines.filter((l, i) => l !== stored[i]) }
}

function toQuote(p: PlannedChange, current: BillingSubscription | null, lines: SnapshotLine[], currency: string): Quote {
  return {
    kind: p.kind,
    interval: p.interval,
    currency,
    lines,
    monthlyPaise: p.monthlyPaise,
    cyclePaise: p.cyclePaise,
    beforeCyclePaise: p.beforeCyclePaise,
    upfrontPaise: p.upfrontPaise,
    startAt: p.startAt ? new Date(p.startAt).toISOString() : null,
    methods: p.methods,
    current: current ? { id: current.id, status: current.status, currentEnd: current.currentEnd } : null,
  }
}

export async function quote(tenantId: string, change: Change = {}): Promise<Quote> {
  const { lines, current, change: full, m } = await load(tenantId, change)
  const p = planChange(tenantId, lines, current, full)
  return toQuote(p, current, await snapshot(tenantId, p.after, p.at, p.onBill), m.terms.currency)
}

export type ChangeResult =
  | { status: 'checkout'; checkoutUrl: string; subscriptionId: string; razorpaySubscriptionId: string; quote: Quote }
  | { status: 'scheduled'; effectiveAt: string | null; checkoutUrl: string | null; quote: Quote }
  | { status: 'cancelled'; endsAt: string | null; quote: Quote }
  | { status: 'unchanged'; quote: Quote }

export interface Payer {
  email: string
  name?: string | null
}

/**
 * Apply a change to a workspace's bill: write its lines and, when the amount changes, create the subscription the
 * owner authorises. Throws on a Razorpay or database failure before anything is written.
 */
export async function applyChange(tenantId: string, change: Change, payer: Payer): Promise<ChangeResult> {
  const { lines, current, change: full, m, rebilled } = await load(tenantId, change)
  const currency = m.terms.currency
  const planned = planChange(tenantId, lines, current, full)
  const paying = isPaying(current)
  const replaces = paying || current?.status === 'halted' ? current : null
  const refused = billRefusal(tenantId, planned, m, replaces)
  if (refused) throw refused
  const withCoupons = planned.kind === 'new' && !!full.firstCoupons
  if (withCoupons && !couponsApply(currency)) logRefusal(tenantId, new Error(`coupons are not held on a bill in ${currency}`))
  // Priced on the bill as planned: a plan coupon's months are paid at checkout, the subscription starts after them.
  const coupons: CheckoutCoupons | null =
    withCoupons && couponsApply(currency)
      ? await firstCheckoutCoupons({
          tenantId,
          interval: planned.interval,
          lines: planned.after.filter(l => planned.onBill(l, planned.at)).map(l => ({ kind: l.kind, ref: l.ref, amountPaise: effectivePaise(l, planned.after, planned.at, planned.onBill) })),
          replaces: current?.status === 'created' && current.isCurrent ? current.id : null,
        })
      : null
  const first = coupons?.first ?? null
  const p: PlannedChange = first ? { ...planned, startAt: first.startAt, upfrontPaise: first.paise } : planned
  const snap = await snapshot(tenantId, p.after, p.at, p.onBill)
  const qt = toQuote(p, current, snap, currency)
  const pool = controlPlanePool()

  if (p.kind === 'unchanged') {
    // Nothing more to charge (the store's included site): it goes straight onto the paying subscription.
    await writeRebilled(p, rebilled)
    await writeLines(p, paying ? current!.id : null)
    await startFree(tenantId, p, current)
    // A line taken out of a checkout nobody approved yet: that checkout goes, the next one asks the right amount.
    await dropCheckouts(tenantId, lines.filter(l => p.removed.some(r => r.id === l.id)))
    return { status: 'unchanged', quote: qt }
  }
  if (p.kind === 'cancel') {
    await cancelSubscription(current!.razorpaySubscriptionId, { cancelAtCycleEnd: true })
    await writeLines(p, null)
    await abandonPending(tenantId)
    return { status: 'cancelled', endsAt: current!.currentEnd, quote: qt }
  }

  const tenant = (await pool.query<{ slug: string }>(`SELECT slug FROM tenants WHERE id = $1`, [tenantId])).rows[0]
  // Applied at authorisation: only an increase (or Pay now) carries it; a decrease moves the store at cycle end.
  const amounts = p.raised.map(r => ({ kind: r.line.kind, ref: r.line.ref, amountPaise: r.amountPaise }))
  const pendingChange: PendingChange | null =
    p.kind === 'increase' || p.replaceNow ? { ...(full.pendingChange ?? {}), ...(amounts.length ? { amounts } : {}), ...(p.replaceNow ? { replaceNow: true } : {}) } : null
  const isFirst = !replaces
  // A replacement made during a coupon's prepaid months starts after them and keeps them for the next change.
  const during = replaces ? prepaidPeriod(replaces, Date.now()) : null
  const carried: SubscriptionCoupon | null = during
    ? { codes: [], first: null, prepaid: { ...during.terms, planSlug: full.pendingChange?.plan?.slug ?? during.terms.planSlug, from: new Date(during.from).toISOString(), until: new Date(during.until).toISOString() } }
    : null
  const couponCol = coupons?.state ?? carried

  // A bill in the store's own currency notes the version it was priced at; its first payment fixes it (webhook.ts).
  const version: Record<string, string> = currency !== RUPEE && m.terms.set ? { price_set_id: m.terms.set.id } : {}
  const id = (await pool.query<{ id: string }>(`SELECT public.uuid_generate_v4() AS id`)).rows[0].id
  const created = await createBillingSubscription({
    interval: p.interval,
    amountPaise: p.cyclePaise,
    currency,
    startAt: p.startAt ? Math.floor(p.startAt / 1000) : null,
    upfrontPaise: p.upfrontPaise,
    upfrontLabel: first?.label ?? 'Added for the rest of this billing cycle',
    ownerEmail: payer.email,
    notes: { tenant_id: tenantId, tenant_slug: tenant?.slug ?? '', billing: '1', billing_subscription_id: id, ...version },
  })

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    // A first subscription is current at once; a replacement only once the owner authorises it (webhook.ts).
    if (isFirst && current) {
      await client.query(`UPDATE billing_subscriptions SET is_current = false, status = 'abandoned', updated_at = now() WHERE id = $1`, [current.id])
    }
    await client.query(
      `INSERT INTO billing_subscriptions (id, tenant_id, razorpay_subscription_id, razorpay_plan_id, mode, status, is_current, billing_interval,
         amount_paise, upfront_paise, lines, pending_change, replaces_id, start_at, checkout_url, currency, inr_rate${couponCol ? ', coupon' : ''})
       VALUES ($1, $2, $3, $4, $5, 'created', $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12, $13, $14, $15, $16${couponCol ? ', $17::jsonb' : ''})`,
      [
        id, tenantId, created.subscriptionId, created.planId, await centralRazorpayMode(), isFirst, p.interval, p.cyclePaise, p.upfrontPaise,
        JSON.stringify(snap), pendingChange ? JSON.stringify(pendingChange) : null, replaces?.id ?? null,
        // A replacement keeps the rate of the subscription it replaces.
        p.startAt ? new Date(p.startAt).toISOString() : null, created.shortUrl || null, currency, replaces ? replaces.inrRate : m.terms.inrRate,
        ...(couponCol ? [JSON.stringify(couponCol)] : []),
      ]
    )
    await client.query(
      `INSERT INTO razorpay_subscription_index (razorpay_subscription_id, tenant_id, collecting_account, local_subscription_id)
       VALUES ($1, $2, 'billing', $3) ON CONFLICT (razorpay_subscription_id) DO NOTHING`,
      [created.subscriptionId, tenantId, id]
    )
    await writeRebilled(p, rebilled, client)
    await writeLines(p, id, client)
    if (coupons) await holdCheckoutCoupons(tenantId, id, isFirst ? (current?.id ?? null) : null, coupons, client)
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    await cancelSubscription(created.subscriptionId, { cancelAtCycleEnd: false }).catch(() => {})
    throw e
  } finally {
    client.release()
  }
  await startFree(tenantId, p, current)
  // A store's first checkout is mirrored on the tenant row (onboarding and the admin read it from there).
  if (isFirst && p.after.some(l => l.kind === 'store_plan' && p.onBill(l, p.at))) {
    await pool.query(
      `UPDATE tenants SET razorpay_subscription_id = $2, subscription_status = 'created', billing_interval = $3, razorpay_checkout_url = $4, updated_at = now()
        WHERE id = $1`,
      [tenantId, created.subscriptionId, p.interval, created.shortUrl || null]
    )
  }
  // An earlier replacement still waiting for the owner is replaced by this one (its lines moved over above).
  await abandonPending(tenantId, id)
  // The unpaid first checkout it replaces, and what it held that this one didn't take over.
  if (isFirst && current) await cancelSubscription(current.razorpaySubscriptionId, { cancelAtCycleEnd: false }).catch(() => {})
  if (isFirst && current?.coupon) await releaseBenefits(current.id).catch(() => false)

  if (p.kind === 'decrease') return { status: 'scheduled', effectiveAt: current?.currentEnd ?? null, checkoutUrl: created.shortUrl || null, quote: qt }
  return { status: 'checkout', checkoutUrl: created.shortUrl, subscriptionId: id, razorpaySubscriptionId: created.subscriptionId, quote: qt }
}

/** The checkout's coupons, held for it (taken over from the unpaid checkout it replaces), and its lines' share. */
async function holdCheckoutCoupons(tenantId: string, id: string, from: string | null, c: CheckoutCoupons, client: Q): Promise<void> {
  for (const h of c.holds) {
    const held = await holdBenefit({ ...h, ref: id, from: from ?? undefined, tenantId }, client)
    if (!held) throw new CouponHoldLost()
  }
  for (const l of c.lines) {
    await client.query(`UPDATE billing_lines SET coupon = $4::jsonb, updated_at = now() WHERE tenant_id = $1 AND kind = $2 AND ref = $3 AND status <> 'ended'`, [
      tenantId,
      l.kind,
      l.ref,
      JSON.stringify({ ...l.coupon, ref: id }),
    ])
  }
}

/** Free lines started on a paying subscription run to its cycle end like the rest. */
async function startFree(tenantId: string, p: PlannedChange, current: BillingSubscription | null): Promise<void> {
  if (!p.free.length || !isPaying(current) || !current!.currentEnd) return
  const stored = await listLines(tenantId)
  const free = stored.filter(l => p.free.some(f => sameLine(f, l)))
  await extendEntitlements(tenantId, free, new Date(Date.parse(current!.currentEnd) + DAY_MS)).catch(() => [])
}

/** Unpaid rupee lines the bill charges take its currency first; the plan's own changes are written over them. */
async function writeRebilled(p: PlannedChange, rebilled: readonly BillingLine[], client?: Q): Promise<void> {
  const billed = new Set(p.after.filter(x => p.onBill(x, p.at)).map(x => x.id))
  for (const l of rebilled.filter(x => billed.has(x.id))) await patchLine(l.id, { amount_paise: l.amountPaise, next_amount_paise: l.nextAmountPaise, currency: l.currency }, client)
}

/**
 * Writes the planned lines. Lines waiting for a payment (new, migrated, or left by an earlier replacement this one
 * replaces) and newly chosen trials point at `subscriptionId`; free ones start at once.
 */
async function writeLines(p: PlannedChange, subscriptionId: string | null, client?: Q): Promise<void> {
  const c = q(client)
  const sub = subscriptionId ? { subscription_id: subscriptionId } : {}
  const isFree = (l: BillingLine) => p.free.some(f => sameLine(f, l))
  for (const l of p.removed) {
    if (l.status === 'trial') await patchLine(l.id, { subscription_id: null }, c)
    else if (l.status === 'ending') await patchLine(l.id, { status: 'ending', ends_at: l.endsAt }, c)
    else await patchLine(l.id, { status: 'ended', ends_at: l.endsAt ?? new Date().toISOString() }, c)
  }
  for (const { line, amountPaise } of p.lowered) await patchLine(line.id, { next_amount_paise: amountPaise, changes_at: line.changesAt }, c)
  // Raised prices on a paid line apply once the replacement is authorised (pending_change.amounts).
  for (const { line, amountPaise } of p.repriced) await patchLine(line.id, { amount_paise: amountPaise, next_amount_paise: null, changes_at: null }, c)
  for (const l of p.restored) await patchLine(l.id, { status: 'active', ends_at: null }, c)
  for (const l of p.migrated) await patchLine(l.id, isFree(l) ? { status: 'active', ...sub } : { status: 'awaiting_payment', ...sub }, c)
  for (const l of p.covered) await patchLine(l.id, isFree(l) ? { status: 'active', ...sub } : sub, c)
  for (const l of p.after) {
    if (l.status === 'awaiting_payment' && !l.id.startsWith('new:') && subscriptionId && l.subscriptionId !== subscriptionId && !p.migrated.includes(l)) {
      await patchLine(l.id, sub, c)
    }
  }
  for (const l of p.added) {
    const row = await openLine({ tenantId: l.tenantId, kind: l.kind, ref: l.ref, amountPaise: l.amountPaise, currency: l.currency, status: isFree(l) ? 'active' : l.status, trialEndsAt: l.trialEndsAt }, c)
    if (subscriptionId && (row.status === 'awaiting_payment' || row.status === 'trial' || isFree(l))) await patchLine(row.id, sub, c)
  }
}

/** Checkouts nobody approved yet that held one of these lines are abandoned and cancelled at Razorpay, so nobody approves
 *  more than the page says. A store's first checkout stays (the store waits on it). */
async function dropCheckouts(tenantId: string, held: readonly BillingLine[]): Promise<void> {
  const ids = [...new Set(held.map(l => l.subscriptionId).filter((x): x is string => !!x))]
  if (!ids.length) return
  const r = await controlPlanePool().query<{ id: string; razorpay_subscription_id: string; held: boolean }>(
    `UPDATE billing_subscriptions b SET status = 'abandoned', is_current = false, updated_at = now()
      WHERE b.tenant_id = $1 AND b.id = ANY($2::uuid[]) AND b.status = 'created'
        AND NOT (b.is_current AND EXISTS (SELECT 1 FROM billing_lines l WHERE l.tenant_id = b.tenant_id AND l.kind = 'store_plan' AND l.status <> 'ended'))
      RETURNING b.id, b.razorpay_subscription_id, b.coupon IS NOT NULL AS held`,
    [tenantId, ids]
  )
  for (const s of r.rows) {
    await cancelSubscription(s.razorpay_subscription_id, { cancelAtCycleEnd: false }).catch(() => {})
    await releaseUnstartedLines(s.id)
    if (s.held) await releaseBenefits(s.id).catch(() => false)
  }
}

/** Replacements still waiting for the owner become abandoned (other than `keep`), and are cancelled at Razorpay. */
export async function abandonPending(tenantId: string, keep?: string): Promise<number> {
  const r = await controlPlanePool().query<{ id: string; razorpay_subscription_id: string; held?: boolean }>(
    `UPDATE billing_subscriptions SET status = 'abandoned', updated_at = now()
      WHERE tenant_id = $1 AND NOT is_current AND status = 'created' AND id IS DISTINCT FROM $2 RETURNING id, razorpay_subscription_id, coupon IS NOT NULL AS held`,
    [tenantId, keep ?? null]
  )
  for (const s of r.rows) {
    await cancelSubscription(s.razorpay_subscription_id, { cancelAtCycleEnd: false }).catch(() => {})
    await releaseUnstartedLines(s.id)
    if (s.held) await releaseBenefits(s.id).catch(() => false)
  }
  return r.rowCount ?? 0
}

// ── Workflows ────────────────────────────────────────────────────────────────

export const addLine = (tenantId: string, line: LineInput, payer: Payer) => applyChange(tenantId, { add: [line] }, payer)
export const removeLine = (tenantId: string, line: LineRef, payer: Payer) => applyChange(tenantId, { remove: [line] }, payer)

/** Pay now on a halted subscription: a replacement that charges at once and cancels the halted one. */
export async function payNow(tenantId: string, payer: Payer): Promise<ChangeResult> {
  const current = await currentSubscription(tenantId)
  if (current?.status !== 'halted') throw new Error('Nothing is overdue.')
  return applyChange(tenantId, { immediate: true }, payer)
}

/** Cancel everything at cycle end (a Showcase-only workspace closing). */
export async function cancelAll(tenantId: string, payer: Payer): Promise<ChangeResult> {
  const lines = await listLines(tenantId)
  return applyChange(tenantId, { remove: lines.filter(l => l.status !== 'legacy_wallet').map(l => ({ kind: l.kind, ref: l.ref })) }, payer)
}

/**
 * A Mandatory store's first subscription at KYC approval: its plan (at priceInrMonth, else tenant_compute's price) plus
 * the add-ons picked at signup, charged at checkout. applyChange mirrors it onto the tenant row; the requests it
 * included are cleared.
 */
export async function startStoreSubscription(tenantId: string, payer: Payer, priceInrMonth?: number): Promise<ChangeResult> {
  const pool = controlPlanePool()
  const t = (await pool.query<{ requested_addons: string[] | null; billing_interval: string | null }>(`SELECT requested_addons, billing_interval FROM tenants WHERE id = $1`, [tenantId])).rows[0]
  const requested = (t?.requested_addons ?? []).filter(a => a === 'ad_free' || a === 'messaging')
  const plan: LineInput = { kind: 'store_plan', ...(priceInrMonth && priceInrMonth > 0 ? { inrMonth: priceInrMonth, plan: await storePlanKey(tenantId) } : {}) }
  const add: LineInput[] = [plan, ...requested.map(a => (a === 'ad_free' ? { kind: 'ad_free' as const } : { kind: 'messaging_addon' as const, ref: 'both' }))]
  const interval: BillingInterval = t?.billing_interval === 'yearly' ? 'yearly' : 'monthly'
  const start = () => applyChange(tenantId, { add, interval, immediate: true, firstCoupons: true }, payer)
  // Another payment took a benefit meanwhile: the checkout is made again with what is left.
  const result = await start().catch(e => (e instanceof CouponHoldLost ? start() : Promise.reject(e)))
  if (result.status === 'checkout' && requested.length) {
    await pool.query(`UPDATE tenants SET requested_addons = '{}'::text[], updated_at = now() WHERE id = $1`, [tenantId])
  }
  return result
}

/**
 * A store's plan or servers change. Higher: a replacement collecting the difference upfront, and the plan moves only
 * when the owner authorises it (pending_change). Lower: the price drops at cycle end; the caller holds the plan move
 * (setPendingPlan) until the next charge applies it.
 */
export function changeStorePlan(
  tenantId: string,
  c: { planSlug: string; interval: BillingInterval; priceInrMonth: number; spec?: unknown; applyMode?: 'window' | 'now'; ownerId?: string | null },
  payer: Payer
): Promise<ChangeResult> {
  // The Indian list's rupees, made the store's price in its currency (the plan size's own price first).
  const size = specSize(c.spec)
  const price = { inrMonth: c.priceInrMonth, plan: size ? { slug: c.planSlug, size } : null }
  return applyChange(
    tenantId,
    {
      // add is a no-op when the store already has its line (a store from before the backfill gets one).
      add: [{ kind: 'store_plan', ...price }],
      amounts: [{ kind: 'store_plan', ref: '', ...price }],
      interval: c.interval,
      pendingChange: { plan: { slug: c.planSlug, interval: c.interval }, spec: c.spec, applyMode: c.applyMode, ownerId: c.ownerId ?? null },
    },
    payer
  )
}

/** Closing a store ends its plan and store-only add-ons at cycle end; Showcase sites stay on the subscription. */
export async function closeStoreLines(tenantId: string, payer: Payer): Promise<ChangeResult> {
  const lines = await listLines(tenantId)
  const remove = lines.filter(l => STORE_ONLY.includes(l.kind) && l.status !== 'legacy_wallet').map(l => ({ kind: l.kind, ref: l.ref }))
  return applyChange(tenantId, { remove }, payer)
}

export interface LineBillingState {
  /** null: not on the bill. */
  lineStatus: LineStatus | null
  /** An ending line's last day. */
  endsAt: string | null
  /** The owner still has to approve a checkout that adds it. */
  checkoutUrl: string | null
  /** A platform coupon makes it free: until a day (a trial it pays), or for its next charges. Absent without one. */
  coupon?: LineCouponView
}

export interface LineCouponView {
  code: string
  freeUntil: string | null
  /** Charges still given back (a yearly one counts its months). */
  monthsLeft: number
  /** On a yearly bill: its months come back once, after the next yearly charge. */
  yearly?: true
}

/** A line's coupon as the owner reads it; null when it has nothing left. */
export function couponView(c: LineCoupon | null | undefined, now = Date.now(), interval?: string | null): LineCouponView | null {
  if (!c) return null
  const freeUntil = c.freeUntil && Date.parse(c.freeUntil) > now ? new Date(c.freeUntil).toISOString() : null
  if (!freeUntil && !(c.monthsLeft > 0)) return null
  return { code: c.code, freeUntil, monthsLeft: c.monthsLeft, ...(interval === 'yearly' ? { yearly: true as const } : {}) }
}

/** Where one line stands on the workspace's bill (the add-on cards). */
export async function lineBillingState(tenantId: string, kind: LineKind, ref = ''): Promise<LineBillingState> {
  const r = await controlPlanePool().query<{ status: LineStatus; ends_at: string | null; checkout_url: string | null; sub_status: string | null; coupon: LineCoupon | null; sub_interval: string | null }>(
    `SELECT l.status, l.ends_at, b.checkout_url, b.status AS sub_status, l.coupon, b.billing_interval AS sub_interval FROM billing_lines l
       LEFT JOIN billing_subscriptions b ON b.id = l.subscription_id
      WHERE l.tenant_id = $1 AND l.kind = $2 AND l.ref = $3 AND l.status <> 'ended'`,
    [tenantId, kind, ref]
  )
  const row = r.rows[0]
  if (!row) return { lineStatus: null, endsAt: null, checkoutUrl: null }
  const coupon = couponView(row.coupon, Date.now(), row.sub_interval)
  return {
    lineStatus: row.status,
    endsAt: row.ends_at ? new Date(row.ends_at).toISOString() : null,
    checkoutUrl: row.status === 'awaiting_payment' && row.sub_status === 'created' ? row.checkout_url : null,
    ...(coupon ? { coupon } : {}),
  }
}
