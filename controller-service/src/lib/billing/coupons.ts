import 'server-only'
import type { PoolClient } from 'pg'
import { controlPlanePool } from '@/lib/tenant-registry'
import { benefitFor, type FittingBenefit } from '@controller/lib/platform-coupons/claims'
import { planOffPaise } from '@controller/lib/platform-coupons/terms'
import { COUPON_ADDONS, type CouponAddon, type CouponBenefit } from '@controller/lib/platform-coupons/types'
import type { BillingInterval } from '@controller/lib/payments/razorpay-subscriptions'
import { firstCouponPayment, monthsAfterFirst, type LineCoupon, type SubscriptionCoupon } from './coupon-math'
import { YEARLY_MULTIPLIER, type LineKind } from './lines'

// Platform coupons on the bill (coupon-math.ts has the arithmetic). A store's first checkout holds the owner's best plan
// coupon and add-on coupons for what it charges (ref = the billing subscription's id): the plan's months are paid at
// once at the lower price and the subscription starts after them; add-ons ticked at sign-up cost nothing for their months.

type Q = Pick<PoolClient, 'query'>

/** The owner of a workspace (who takes coupons). */
export async function workspaceOwner(tenantId: string, q: Q = controlPlanePool()): Promise<string | null> {
  const r = await q.query<{ owner_id: string }>(`SELECT owner_id FROM owner_tenants WHERE tenant_id = $1 ORDER BY (role = 'owner') DESC, created_at LIMIT 1`, [tenantId])
  return r.rows[0]?.owner_id ?? null
}

export async function planSlugOf(tenantId: string, q: Q = controlPlanePool()): Promise<string | null> {
  const r = await q.query<{ slug: string | null }>(`SELECT p.slug FROM tenants t LEFT JOIN plans p ON p.id = t.plan_id WHERE t.id = $1`, [tenantId])
  return r.rows[0]?.slug ?? null
}

/** Rupees a plan coupon saves over its months (yearly: its share of the year). */
export function planWorthInr(b: CouponBenefit, plan: { slug: string; monthlyPaise: number }, interval: BillingInterval): number {
  if (b.kind !== 'plan') return 0
  const off = planOffPaise(b, plan)
  return (interval === 'yearly' ? (off * YEARLY_MULTIPLIER * Math.min(b.months, 12)) / 12 : off * b.months) / 100
}

export const isCouponAddon = (kind: string): kind is CouponAddon => (COUPON_ADDONS as readonly string[]).includes(kind)

/** Rupees an add-on coupon saves on this line over its months. */
export const addonWorthInr = (b: CouponBenefit, kind: LineKind, monthlyPaise: number) => (b.kind === 'addon' && b.addon === kind ? (monthlyPaise * b.months) / 100 : 0)

/** A held benefit can't be held for this checkout any more (another payment took it meanwhile). */
export class CouponHoldLost extends Error {
  constructor() {
    super('A coupon was used elsewhere meanwhile.')
  }
}

export interface CheckoutCoupons {
  state: SubscriptionCoupon
  holds: { claimId: string; index: number; benefit: CouponBenefit; listInr: number; offInr: number }[]
  /** A prepaid first period: paid at checkout, the subscription's first charge at startAt. */
  first: { startAt: number; paise: number; label: string } | null
  /** Add-ons whose free months go past the first payment: given back on the next charges. `ref` is filled in. */
  lines: { kind: LineKind; ref: string; coupon: Omit<LineCoupon, 'ref'> }[]
}

const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * What the owner's coupons do to a store's first checkout: null when none fits. Read only: applyChange holds the
 * benefits with the subscription it writes.
 */
export async function firstCheckoutCoupons(o: {
  tenantId: string
  interval: BillingInterval
  lines: { kind: LineKind; ref: string; amountPaise: number }[]
  /** The unpaid checkout this one replaces: what it holds counts as the owner's. */
  replaces?: string | null
  now?: number
}): Promise<CheckoutCoupons | null> {
  const ownerId = await workspaceOwner(o.tenantId)
  if (!ownerId) return null
  const now = o.now ?? Date.now()
  const plan = o.lines.find(l => l.kind === 'store_plan')
  const slug = (await planSlugOf(o.tenantId)) ?? ''
  const ref = o.replaces ?? undefined
  const planB: FittingBenefit | null = plan ? await benefitFor(ownerId, b => planWorthInr(b, { slug, monthlyPaise: plan.amountPaise }, o.interval), ref) : null
  const addons: { line: (typeof o.lines)[number]; b: FittingBenefit }[] = []
  for (const line of o.lines.filter(l => isCouponAddon(l.kind) && l.amountPaise > 0)) {
    const b = await benefitFor(ownerId, x => addonWorthInr(x, line.kind, line.amountPaise), ref)
    if (b && !addons.some(a => a.b.claimId === b.claimId && a.b.index === b.index)) addons.push({ line, b })
  }
  if (!planB && !addons.length) return null

  const monthlyPaise = o.lines.reduce((n, l) => n + l.amountPaise, 0)
  const months = (b: FittingBenefit) => (b.benefit.kind === 'plan' || b.benefit.kind === 'addon' ? b.benefit.months : 0)
  const holds: CheckoutCoupons['holds'] = []
  let state: SubscriptionCoupon = { codes: [], first: null }
  let first: CheckoutCoupons['first'] = null
  let periodMonths = 0
  if (planB && plan && planB.benefit.kind === 'plan') {
    const b = planB.benefit
    const off = planOffPaise(b, { slug, monthlyPaise: plan.amountPaise })
    const fp = firstCouponPayment({
      interval: o.interval,
      monthlyPaise,
      planOffPaise: off,
      months: b.months,
      addons: addons.map(a => ({ monthlyPaise: a.line.amountPaise, months: months(a.b) })),
      now,
    })
    periodMonths = fp.periodMonths
    state.first = {
      code: planB.code,
      percentOff: b.percentOff,
      amountOffInr: b.amountOffInr,
      plans: b.plans,
      months: b.months,
      planSlug: slug || null,
      periodMonths: fp.periodMonths,
      paise: fp.paise,
      offPaise: fp.offPaise,
      monthlyPaise,
    }
    first = { startAt: fp.startAt, paise: fp.paise, label: fp.periodMonths === 1 ? `First month with coupon ${planB.code}` : `First ${fp.periodMonths} months with coupon ${planB.code}` }
    holds.push({ claimId: planB.claimId, index: planB.index, benefit: b, listInr: r2((plan.amountPaise * b.months) / 100), offInr: r2(planB.offInr) })
  }
  const lines: CheckoutCoupons['lines'] = []
  for (const a of addons) {
    holds.push({ claimId: a.b.claimId, index: a.b.index, benefit: a.b.benefit, listInr: r2(a.b.offInr), offInr: r2(a.b.offInr) })
    // Inside a first payment its months are left out of it; the rest come back on the next charges.
    const left = first ? monthsAfterFirst(months(a.b), periodMonths) : months(a.b)
    if (left > 0) lines.push({ kind: a.line.kind, ref: a.line.ref, coupon: { code: a.b.code, claimId: a.b.claimId, index: a.b.index, benefit: a.b.benefit, monthsLeft: left } })
  }
  state = { ...state, codes: [...new Set([planB?.code, ...addons.map(a => a.b.code)].filter((c): c is string => !!c))] }
  return { state, holds, first, lines }
}
