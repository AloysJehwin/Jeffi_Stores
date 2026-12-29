import 'server-only'
import { RUPEE } from '@jeffi/pricing'
import { controlPlanePool } from '@/lib/tenant-registry'
import { chargedAt, cyclePaise, effectivePaise, lineLabels, listLines, monthlyTotal, paymentMethodsFor, type LineKind, type LineStatus, type PaymentMethod } from './lines'
import { couponView, currentSubscription, pendingReplacement, type BillingSubscription, type LineCouponView } from './subscription'
import { addMonths, couponShare, lineOffPaise, prepaidPeriod } from './coupon-math'
import { planSlugOf } from './coupons'

// What the owner's Billing page (and GET /api/ecom/billing/subscription) shows about the workspace's subscription.
// Every …Paise counts the smallest unit of the currency beside it (the bill's: rupees, or the store's own).

export interface OverviewLine {
  id: string
  kind: LineKind
  ref: string
  label: string
  status: LineStatus
  /** What its amounts count in; rupees when absent. */
  currency?: string
  /** Monthly, after the store's included site and any lower price that has started. */
  amountPaise: number
  /** A lower price from changesAt. */
  nextAmountPaise: number | null
  changesAt: string | null
  trialEndsAt: string | null
  endsAt: string | null
  graceUntil: string | null
  /** A platform coupon on it, and what it takes off a month now (yearly: what comes back of the next charge). Absent without one. */
  coupon?: LineCouponView & { offPaise: number; backPaise?: number }
}

export interface OverviewSubscription {
  id: string
  status: string
  interval: 'monthly' | 'yearly'
  currency?: string
  amountPaise: number
  currentEnd: string | null
  startAt: string | null
  paymentMethod: string | null
  graceUntil: string | null
  checkoutUrl: string | null
  /** Paid at once with a plan coupon until this day; the normal price starts then. Absent without one. */
  prepaid?: { code: string; until: string }
}

export interface BillingOverview {
  current: OverviewSubscription | null
  /** A change waiting for the owner's approval. */
  pending: (OverviewSubscription & { upfrontPaise: number }) | null
  lines: OverviewLine[]
  /** What monthlyPaise, cyclePaise and the coupons count in: the bill's currency. */
  currency?: string
  monthlyPaise: number
  cyclePaise: number
  methods: PaymentMethod[]
  /** Lines still paid from the wallet: the owner should subscribe (/dashboard/billing/subscribe). */
  legacy: number
  charges: { paymentId: string; currency?: string; amountPaise: number; refundedPaise: number; chargedAt: string; periodEnd: string | null }[]
  /** What the lines' coupons give back of the next charge, and their codes. Absent without one. */
  nextCoupon?: { paise: number; codes: string[] }
}

const view = (s: BillingSubscription): OverviewSubscription => ({
  id: s.id,
  status: s.status,
  interval: s.interval,
  currency: s.currency,
  amountPaise: s.amountPaise,
  currentEnd: s.currentEnd,
  startAt: s.startAt,
  paymentMethod: s.paymentMethod,
  graceUntil: s.graceUntil,
  checkoutUrl: s.status === 'created' || s.status === 'halted' || s.status === 'pending' ? s.checkoutUrl : null,
  ...prepaidView(s),
})

function prepaidView(s: BillingSubscription): { prepaid?: { code: string; until: string } } {
  const p = s.coupon ? prepaidPeriod(s, Date.now()) : null
  return p ? { prepaid: { code: p.terms.code, until: new Date(p.until).toISOString() } } : {}
}

export async function billingOverview(tenantId: string): Promise<BillingOverview> {
  const [lines, current, pending, charges] = await Promise.all([
    listLines(tenantId),
    currentSubscription(tenantId),
    pendingReplacement(tenantId),
    controlPlanePool()
      .query(
        `SELECT razorpay_payment_id, currency, amount_paise, refunded_paise, charged_at, period_end FROM billing_charges WHERE tenant_id = $1 ORDER BY charged_at DESC LIMIT 12`,
        [tenantId]
      )
      .catch(() => ({ rows: [] as any[] })),
  ])
  const label = await lineLabels(tenantId, lines)
  const at = Date.now()
  const interval = current?.interval ?? 'monthly'
  const monthly = monthlyTotal(lines, at)
  const coupons = lines.some(l => l.coupon) ? await lineCoupons(tenantId, lines, current, at) : null
  return {
    current: current ? view(current) : null,
    pending: pending ? { ...view(pending), checkoutUrl: pending.checkoutUrl, upfrontPaise: pending.upfrontPaise } : null,
    lines: lines.map(l => ({
      id: l.id,
      kind: l.kind,
      ref: l.ref,
      label: label(l),
      status: l.status,
      currency: l.currency,
      amountPaise: chargedAt(l, at) || l.status === 'trial' ? effectivePaise(l, lines, at) : l.amountPaise,
      nextAmountPaise: l.nextAmountPaise,
      changesAt: l.changesAt,
      trialEndsAt: l.trialEndsAt,
      endsAt: l.endsAt,
      graceUntil: l.graceUntil,
      ...(coupons?.lines.has(l.id) ? { coupon: coupons.lines.get(l.id) } : {}),
    })),
    currency: current?.currency ?? lines[0]?.currency ?? RUPEE,
    monthlyPaise: monthly,
    cyclePaise: cyclePaise(monthly, interval),
    methods: paymentMethodsFor(),
    legacy: lines.filter(l => l.status === 'legacy_wallet').length,
    charges: charges.rows.map((c: any) => ({
      paymentId: c.razorpay_payment_id,
      currency: String(c.currency ?? RUPEE).trim(),
      amountPaise: Number(c.amount_paise),
      refundedPaise: Number(c.refunded_paise),
      chargedAt: new Date(c.charged_at).toISOString(),
      periodEnd: c.period_end ? new Date(c.period_end).toISOString() : null,
    })),
    ...(coupons?.next ? { nextCoupon: coupons.next } : {}),
  }
}

/** Each line's coupon as the owner reads it, and what they give back of the next charge (as bookChargeCoupon books it). */
async function lineCoupons(tenantId: string, lines: Awaited<ReturnType<typeof listLines>>, current: BillingSubscription | null, at: number) {
  const slug = await planSlugOf(tenantId).catch(() => null)
  const out = new Map<string, LineCouponView & { offPaise: number; backPaise?: number }>()
  for (const l of lines) {
    const view = couponView(l.coupon, at, current?.interval)
    if (view && l.coupon) out.set(l.id, { ...view, offPaise: lineOffPaise(l.coupon, effectivePaise(l, lines, at), slug) })
  }
  const from = current && ['created', 'authenticated', 'active', 'pending'].includes(current.status) ? current.currentEnd ?? current.startAt : null
  if (!current || !from) return { lines: out, next: null }
  const start = Date.parse(from)
  const end = addMonths(start, current.interval === 'yearly' ? 12 : 1)
  let paise = 0
  const codes = new Set<string>()
  for (const l of lines) {
    if (!l.coupon || !chargedAt(l, start)) continue
    const share = couponShare({ coupon: l.coupon, offMonthlyPaise: lineOffPaise(l.coupon, effectivePaise(l, lines, start), slug), interval: current.interval, periodStart: start, periodEnd: end }).paise
    const view = out.get(l.id)
    if (view?.yearly) view.backPaise = share
    if (share > 0) {
      paise += share
      codes.add(l.coupon.code)
    }
  }
  paise = Math.min(paise, current.amountPaise)
  return { lines: out, next: paise > 0 ? { paise, codes: [...codes] } : null }
}
