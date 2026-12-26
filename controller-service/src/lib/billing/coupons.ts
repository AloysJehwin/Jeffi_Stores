import 'server-only'
import type { PoolClient } from 'pg'
import { controlPlanePool } from '@/lib/tenant-registry'
import { benefitFor, markBenefitsUsed, type FittingBenefit } from '@controller/lib/platform-coupons/claims'
import { planOffPaise } from '@controller/lib/platform-coupons/terms'
import { COUPON_ADDONS, type CouponAddon, type CouponBenefit } from '@controller/lib/platform-coupons/types'
import { listPaymentRefunds, refundPayment, type BillingInterval } from '@controller/lib/payments/razorpay-subscriptions'
import { couponShare, firstCouponPayment, lineOffPaise, monthsAfterFirst, type LineCoupon, type SubscriptionCoupon } from './coupon-math'
import { effectivePaise, toLine, YEARLY_MULTIPLIER, type BillingLine, type LineKind } from './lines'

// Platform coupons on the bill (coupon-math.ts has the arithmetic). A store's first checkout holds the owner's best plan
// coupon and add-on coupons for what it charges (ref = the billing subscription's id): the plan's months are paid at
// once at the lower price and the subscription starts after them; add-ons ticked at sign-up cost nothing for their months.
// A coupon on a line (a store that pays already) gives its share of the line's next charges back to the payment method.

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
  holds: { claimId: string; index: number; code: string; benefit: CouponBenefit; listInr: number; offInr: number }[]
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
  return ownerCheckoutCoupons({ ...o, ownerId, slug: (await planSlugOf(o.tenantId)) ?? '' })
}

/** firstCheckoutCoupons for an owner and plan: also the sign-up wizard's preview, so both pick the same coupons. */
export async function ownerCheckoutCoupons(o: {
  ownerId: string
  slug: string
  interval: BillingInterval
  lines: { kind: LineKind; ref: string; amountPaise: number }[]
  replaces?: string | null
  now?: number
}): Promise<CheckoutCoupons | null> {
  const { ownerId, slug } = o
  const now = o.now ?? Date.now()
  const plan = o.lines.find(l => l.kind === 'store_plan')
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
    holds.push({ claimId: planB.claimId, index: planB.index, code: planB.code, benefit: b, listInr: r2((plan.amountPaise * b.months) / 100), offInr: r2(planB.offInr) })
  }
  const lines: CheckoutCoupons['lines'] = []
  for (const a of addons) {
    holds.push({ claimId: a.b.claimId, index: a.b.index, code: a.b.code, benefit: a.b.benefit, listInr: r2(a.b.offInr), offInr: r2(a.b.offInr) })
    // Inside a first payment its months are left out of it; the rest come back on the next charges.
    const left = first ? monthsAfterFirst(months(a.b), periodMonths) : months(a.b)
    if (left > 0) lines.push({ kind: a.line.kind, ref: a.line.ref, coupon: { code: a.b.code, claimId: a.b.claimId, index: a.b.index, benefit: a.b.benefit, monthsLeft: left } })
  }
  state = { ...state, codes: [...new Set([planB?.code, ...addons.map(a => a.b.code)].filter((c): c is string => !!c))] }
  return { state, holds, first, lines }
}

/** A charge's coupon share (billing_charges.coupon), given back to the payment method once. */
export interface ChargeCoupon {
  paise: number
  codes: string[]
  lines: { id: string; paise: number }[]
  state: 'due' | 'refunding' | 'done'
  claimedAt?: string | null
  refundId?: string | null
}

/**
 * Books a charge's coupon share once: what each line's coupon gives back of [start, end), never more than `capPaise`
 * (the payment less what else goes back), the lines' months counted down and their holds used, in one transaction.
 * A charge on a plan the coupon isn't for gives nothing and counts no month. Null when nothing goes back or it was
 * booked already.
 */
export async function bookChargeCoupon(o: {
  chargeId: string
  tenantId: string
  interval: BillingInterval
  /** The workspace's lines; those the charge pays for and that carry a coupon count. */
  lines: readonly BillingLine[]
  paid: (l: BillingLine) => boolean
  start: number
  end: number
  capPaise: number
}): Promise<ChargeCoupon | null> {
  const ids = o.lines.filter(l => l.coupon && o.paid(l)).map(l => l.id)
  if (!ids.length) return null
  const slug = (await planSlugOf(o.tenantId)) ?? ''
  const client = await controlPlanePool().connect()
  try {
    await client.query('BEGIN')
    const charge = await client.query(`SELECT coupon FROM billing_charges WHERE id = $1 FOR UPDATE`, [o.chargeId])
    if (!charge.rowCount || charge.rows[0].coupon) {
      await client.query('ROLLBACK')
      return null
    }
    const locked = (await client.query(`SELECT * FROM billing_lines WHERE id = ANY($1::uuid[]) ORDER BY created_at, id FOR UPDATE`, [ids])).rows.map(toLine)
    const all = o.lines.map(l => locked.find(x => x.id === l.id) ?? l)
    let left = Math.max(0, Math.round(o.capPaise))
    const shares: { line: BillingLine; c: LineCoupon; paise: number; next: LineCoupon | null }[] = []
    for (const l of locked) {
      const c = l.coupon
      if (!c) continue
      const off = lineOffPaise(c, effectivePaise(l, all, o.start), slug)
      if (off <= 0) continue
      const s = couponShare({ coupon: c, offMonthlyPaise: off, interval: o.interval, periodStart: o.start, periodEnd: o.end })
      const paise = Math.min(s.paise, left)
      left -= paise
      const free = !!c.freeUntil && Date.parse(c.freeUntil) > o.end
      shares.push({ line: l, c, paise, next: s.monthsLeft > 0 || free ? { ...c, monthsLeft: s.monthsLeft } : null })
    }
    if (!shares.length) {
      await client.query('ROLLBACK')
      return null
    }
    const paise = shares.reduce((n, s) => n + s.paise, 0)
    const coupon: ChargeCoupon = {
      paise,
      codes: [...new Set(shares.filter(s => s.paise > 0).map(s => s.c.code))],
      lines: shares.map(s => ({ id: s.line.id, paise: s.paise })),
      state: paise > 0 ? 'due' : 'done',
    }
    await client.query(`UPDATE billing_charges SET coupon = $2::jsonb WHERE id = $1`, [o.chargeId, JSON.stringify(coupon)])
    for (const s of shares) await client.query(`UPDATE billing_lines SET coupon = $2::jsonb, updated_at = now() WHERE id = $1`, [s.line.id, s.next ? JSON.stringify(s.next) : null])
    for (const ref of new Set(shares.map(s => s.c.ref))) await markBenefitsUsed(ref, client)
    await client.query('COMMIT')
    return coupon
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

const STALE = `now() - interval '10 minutes'`

/**
 * Gives a booked share back once. The charge is claimed first; a claim left by a run that stopped is taken again
 * (`stale`) only after ten minutes, and a refund Razorpay already made for it is then only recorded.
 */
export async function refundChargeCoupon(chargeId: string, o: { stale?: boolean } = {}): Promise<boolean> {
  const pool = controlPlanePool()
  const r = await pool.query<{ razorpay_payment_id: string; coupon: ChargeCoupon }>(
    `UPDATE billing_charges SET coupon = coupon || jsonb_build_object('state', 'refunding', 'claimedAt', now())
      WHERE id = $1 AND (coupon->>'state' = 'due' OR ($2 AND coupon->>'state' = 'refunding' AND (coupon->>'claimedAt')::timestamptz < ${STALE}))
      RETURNING razorpay_payment_id, coupon`,
    [chargeId, !!o.stale]
  )
  const row = r.rows[0]
  if (!row) return false
  const paise = Math.round(Number(row.coupon.paise) || 0)
  const made = (await listPaymentRefunds(row.razorpay_payment_id)).find(x => x.notes.billing_charge_id === chargeId && x.notes.reason === 'billing_coupon')
  const refundId = made?.id ?? (await refundPayment(row.razorpay_payment_id, paise, { reason: 'billing_coupon', billing_charge_id: chargeId, coupon: row.coupon.codes.join(', ') }))
  await pool.query(
    `UPDATE billing_charges SET refunded_paise = refunded_paise + $2, coupon = coupon || jsonb_build_object('state', 'done', 'refundId', $3::text)
      WHERE id = $1 AND coupon->>'state' = 'refunding'`,
    [chargeId, paise, refundId]
  )
  return true
}

/** Daily: shares a run didn't give back (Razorpay failed, or the run stopped). */
export async function sweepCouponRefunds(): Promise<number> {
  const r = await controlPlanePool().query<{ id: string }>(
    `SELECT id FROM billing_charges
      WHERE (coupon->>'state' = 'due' AND charged_at < ${STALE}) OR (coupon->>'state' = 'refunding' AND (coupon->>'claimedAt')::timestamptz < ${STALE})
      ORDER BY charged_at LIMIT 200`
  )
  let n = 0
  for (const { id } of r.rows) if (await refundChargeCoupon(id, { stale: true }).catch(e => (console.error('[coupons] share not given back:', (e as Error).message), false))) n++
  return n
}
