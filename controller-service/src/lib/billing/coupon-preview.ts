import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { addonPrices } from '@/lib/billing/requested-addons'
import type { AddonId } from '@/lib/billing/addons'
import { planOffPaise } from '@controller/lib/platform-coupons/terms'
import type { PlanCoupon } from '@controller/lib/platform-coupons/types'
import type { BillingInterval } from '@controller/lib/payments/razorpay-subscriptions'
import { firstCouponPayment, lineOffPaise, prepaidPeriod, type LineCoupon } from './coupon-math'
import { ownerCheckoutCoupons } from './coupons'
import { currentSubscription } from './subscription'
import { cyclePaise, YEARLY_MULTIPLIER, type LineKind } from './lines'

// What the owner's coupons do to a price before it is paid: the sign-up wizard's plan step (the first payment) and a
// running store's plan change (its plan line's coupon). Same pickers as the checkout and the charges.

export interface QuoteCoupon {
  /**
   * The plan's coupon: at sign-up the first payment; on a running store what its next charges give back (firstPaise
   * null). `cyclePaise`: each charge after it; `backPaise`: what one charge gives back (yearly: the year's share, once).
   */
  plan: (PlanCoupon & { interval: BillingInterval; cyclePaise: number; backPaise: number }) | null
  /** Add-ons ticked at sign-up that a coupon makes free for months. */
  addons: { id: AddonId; code: string; months: number }[]
  /** A running store in its coupon's prepaid months: a higher price costs the difference until then, a lower one starts then. */
  prepaidUntil: string | null
}

const ADDON_LINE: Record<AddonId, { kind: LineKind; ref: string }> = { messaging: { kind: 'messaging_addon', ref: 'both' }, ad_free: { kind: 'ad_free', ref: '' } }

/** The sign-up wizard: the store's first payment with the owner's coupons (null when none fits). */
export async function signupCoupon(o: { ownerId: string; planSlug: string; interval: BillingInterval; planPaise: number; addons: AddonId[]; now?: number }): Promise<QuoteCoupon | null> {
  if (!(o.planPaise > 0)) return null
  const now = o.now ?? Date.now()
  const prices = o.addons.length ? await addonPrices() : []
  const lines = [
    { kind: 'store_plan' as LineKind, ref: '', amountPaise: o.planPaise },
    ...o.addons.map(id => ({ ...ADDON_LINE[id], amountPaise: Math.round((prices.find(p => p.id === id)?.priceInr ?? 0) * 100) })),
  ]
  const c = await ownerCheckoutCoupons({ ownerId: o.ownerId, slug: o.planSlug, interval: o.interval, lines, now })
  if (!c) return null
  let plan: QuoteCoupon['plan'] = null
  const f = c.state.first
  if (f) {
    const benefit = { kind: 'plan' as const, percentOff: f.percentOff, amountOffInr: f.amountOffInr, months: f.months, plans: f.plans }
    const off = planOffPaise(benefit, { slug: o.planSlug, monthlyPaise: o.planPaise })
    // The plan alone, as the plan's price beside it: add-ons ticked are shown on their own cards.
    const first = firstCouponPayment({ interval: o.interval, monthlyPaise: o.planPaise, planOffPaise: off, months: f.months, addons: [], now })
    plan = { code: f.code, offPaise: off, months: f.months, firstPaise: first.paise, thenPaise: o.planPaise, interval: o.interval, cyclePaise: cyclePaise(o.planPaise, o.interval), backPaise: 0 }
  }
  const addons: QuoteCoupon['addons'] = []
  for (const h of c.holds) {
    if (h.benefit.kind !== 'addon') continue
    const addon = h.benefit.addon
    const id = (Object.keys(ADDON_LINE) as AddonId[]).find(k => ADDON_LINE[k].kind === addon)
    if (id) addons.push({ id, code: h.code, months: h.benefit.months })
  }
  return plan || addons.length ? { plan, addons, prepaidUntil: null } : null
}

/** A running store's plan change: what its plan line's coupon gives back at the new price, and prepaid months. */
export async function runningPlanCoupon(tenantId: string, o: { planSlug: string; interval: BillingInterval; monthlyPaise: number; now?: number }): Promise<QuoteCoupon | null> {
  const now = o.now ?? Date.now()
  const [sub, line] = await Promise.all([
    currentSubscription(tenantId).catch(() => null),
    controlPlanePool()
      .query<{ coupon: LineCoupon | null }>(`SELECT coupon FROM billing_lines WHERE tenant_id = $1 AND kind = 'store_plan' AND status <> 'ended' AND coupon IS NOT NULL LIMIT 1`, [tenantId])
      .then(r => r.rows[0]?.coupon ?? null),
  ])
  const prepaid = sub ? prepaidPeriod(sub, now) : null
  const left = line && (line.monthsLeft > 0 || (line.freeUntil && Date.parse(line.freeUntil) > now)) ? line : null
  const off = left ? lineOffPaise(left, o.monthlyPaise, o.planSlug) : 0
  const back = o.interval === 'yearly' ? Math.round((off * YEARLY_MULTIPLIER * Math.min(left?.monthsLeft ?? 0, 12)) / 12) : off
  const plan: QuoteCoupon['plan'] = left
    ? { code: left.code, offPaise: off, months: left.monthsLeft, firstPaise: null, thenPaise: o.monthlyPaise, interval: o.interval, cyclePaise: cyclePaise(o.monthlyPaise, o.interval), backPaise: back }
    : null
  if (!plan && !prepaid) return null
  return { plan, addons: [], prepaidUntil: prepaid ? new Date(prepaid.until).toISOString() : null }
}

/** An add-on a first checkout charges at its price and gives back after its charges, with its coupon. */
export interface AddonBack {
  id: AddonId
  code: string
  /** Charges that give it back (yearly: the next yearly charge gives back these months' share). */
  months: number
  /** What one charge gives back. */
  backPaise: number
  yearly: boolean
}

/** The add-on coupons of a store's first checkout that come back after charges (those inside a first payment don't). */
export async function checkoutAddonBacks(tenantId: string): Promise<AddonBack[]> {
  const r = await controlPlanePool().query<{ kind: LineKind; amount_paise: number; coupon: LineCoupon; billing_interval: string }>(
    `SELECT l.kind, l.amount_paise, l.coupon, s.billing_interval FROM billing_lines l
       JOIN billing_subscriptions s ON s.tenant_id = l.tenant_id AND s.is_current
      WHERE l.tenant_id = $1 AND l.status <> 'ended' AND l.kind IN ('ad_free', 'messaging_addon')
        AND l.coupon->'benefit'->>'kind' = 'addon' AND l.coupon->>'freeUntil' IS NULL`,
    [tenantId]
  )
  return r.rows.flatMap(row => {
    const months = Number(row.coupon.monthsLeft) || 0
    if (months <= 0) return []
    const yearly = row.billing_interval === 'yearly'
    const off = lineOffPaise(row.coupon, Number(row.amount_paise), null)
    const backPaise = yearly ? Math.round((off * YEARLY_MULTIPLIER * Math.min(months, 12)) / 12) : off
    return [{ id: row.kind === 'ad_free' ? ('ad_free' as const) : ('messaging' as const), code: row.coupon.code, months, backPaise, yearly }]
  })
}
