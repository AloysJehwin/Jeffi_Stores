import 'server-only'
import type { PoolClient } from 'pg'
import { SHOWCASE_PRICES_INR } from '@jeffi/pricing'
import { controlPlanePool, listPlans } from '@/lib/tenant-registry'
import { computePlans, getCatalog, type PlanOption } from '@controller/lib/compute/catalog'
import { planMonth } from '@controller/lib/compute/pricing'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { diffOf } from '@/lib/shared/admin-audit'
import { AD_FREE_PRICE_INR } from '@/lib/billing/ad-free'
import { getMessagingAddonPricing } from '@/lib/billing/messaging-addon'
import { DESIGN_PRICES } from '@controller/lib/site-studio/allowance'
import { toCoupon } from './claims'
import type { CouponPrices } from './cost'
import { CouponInput, asInput, couponProblems, couponState, dayEnd, dayStart, isCouponId, sameBenefits, type CouponProblem, type CouponState } from './schema'
import type { CouponBenefit, CouponSource, CouponStatus, PlatformCoupon } from './types'

// The console's side of the coupons: making and changing them, and what became of them. Owners take and use them in
// claims.ts. A change locks the coupon's row, as taking it does, so neither overlooks the other; each one is audited.

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

export interface AdminCoupon extends PlatformCoupon {
  state: CouponState
  /** Owners who took it, and how many of them used something of it. */
  taken: number
  used: number
  /** Rupees off what its owners paid. */
  discountInr: number
  /** Rupees put into their wallets. */
  creditInr: number
}

/** A coupon in the list, without its note and addresses. */
export interface CouponRow extends Omit<AdminCoupon, 'note' | 'emails'> {
  /** How many people it names; 0 when it names nobody. */
  named: number
}

export interface CouponTotals {
  running: number
  /** Owners who took at least one. */
  owners: number
  discountInr: number
  creditInr: number
}

const COUPONS = `SELECT p.*, k.taken, k.used, k.discount_inr, k.credit_inr
  FROM platform_coupons p
  CROSS JOIN LATERAL (
    SELECT count(DISTINCT c.id)::int AS taken, count(DISTINCT u.claim_id)::int AS used,
           COALESCE(sum(u.discount_inr) FILTER (WHERE u.kind <> 'wallet_credit'), 0)::float8 AS discount_inr,
           COALESCE(sum(u.discount_inr) FILTER (WHERE u.kind = 'wallet_credit'), 0)::float8 AS credit_inr
      FROM platform_coupon_claims c LEFT JOIN platform_coupon_uses u ON u.claim_id = c.id AND u.state = 'used'
     WHERE c.coupon_id = p.id
  ) k`

function toAdminCoupon(r: Record<string, any>): AdminCoupon {
  const c = toCoupon(r)
  return { ...c, state: couponState(c, r.taken), taken: r.taken, used: r.used, discountInr: r.discount_inr, creditInr: r.credit_inr }
}

/** The coupons, newest first, by state and by a part of the code or name; the totals are of all of them. */
export async function listCoupons(f: { state?: string; search?: string } = {}): Promise<{ coupons: CouponRow[]; totals: CouponTotals }> {
  const pool = controlPlanePool()
  const [rows, owners] = await Promise.all([
    pool.query(`${COUPONS} ORDER BY p.created_at DESC, p.id`),
    pool.query(`SELECT count(DISTINCT owner_id)::int AS n FROM platform_coupon_claims`),
  ])
  const all = rows.rows.map(r => {
    const { note: _note, emails, ...c } = toAdminCoupon(r)
    return { ...c, named: emails?.length ?? 0 }
  })
  const q = f.search?.trim().toLowerCase() ?? ''
  return {
    coupons: all.filter(c => (!f.state || c.state === f.state) && (!q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))),
    totals: {
      running: all.filter(c => c.state === 'active').length,
      owners: owners.rows[0].n,
      discountInr: all.reduce((n, c) => n + c.discountInr, 0),
      creditInr: all.reduce((n, c) => n + c.creditInr, 0),
    },
  }
}

export async function getCoupon(id: string): Promise<AdminCoupon | null> {
  if (!isCouponId(id)) return null
  const r = (await controlPlanePool().query(`${COUPONS} WHERE p.id = $1`, [id])).rows[0]
  return r ? toAdminCoupon(r) : null
}

type UseState = 'open' | 'held' | 'used'

/** An owner who took a coupon. */
export interface CouponTaker {
  claimId: string
  owner: { id: string; name: string | null; email: string }
  /** The store they took it for, else the one they have by now. */
  store: { id: string; name: string } | null
  source: CouponSource
  takenAt: string
  usableUntil: string | null
  /** One for each benefit of the coupon, in its order. */
  states: UseState[]
  /** Rupees saved so far, wallet credit included. */
  discountInr: number
}

const USES = `COALESCE(jsonb_object_agg(u.benefit, u.state) FILTER (WHERE u.id IS NOT NULL), '{}'::jsonb) AS uses,
    COALESCE(sum(u.discount_inr) FILTER (WHERE u.state = 'used'), 0)::float8 AS discount_inr`
const statesOf = (r: Record<string, any>): UseState[] => (r.benefits as CouponBenefit[]).map((_, i) => r.uses[i] ?? 'open')

/** As many of a coupon's takers as its page lists. */
const TAKERS_SHOWN = 500

/** Who took a coupon, newest first. */
export async function couponTakers(id: string): Promise<CouponTaker[]> {
  const r = await controlPlanePool().query(
    `SELECT c.id, c.source, c.claimed_at, c.usable_until, p.benefits, o.id AS owner_id, o.name, o.email,
            t.id AS store_id, COALESCE(t.display_name, t.slug) AS store, ${USES}
       FROM platform_coupon_claims c
       JOIN platform_coupons p ON p.id = c.coupon_id
       JOIN owners o ON o.id = c.owner_id
       LEFT JOIN tenants t ON t.id = COALESCE(c.tenant_id, (SELECT ot.tenant_id FROM owner_tenants ot WHERE ot.owner_id = c.owner_id ORDER BY ot.created_at LIMIT 1))
       LEFT JOIN platform_coupon_uses u ON u.claim_id = c.id AND u.state <> 'released'
      WHERE c.coupon_id = $1
      GROUP BY c.id, p.id, o.id, t.id
      ORDER BY c.claimed_at DESC, c.id LIMIT ${TAKERS_SHOWN}`,
    [id]
  )
  return r.rows.map(x => ({
    claimId: x.id,
    owner: { id: x.owner_id, name: x.name ?? null, email: x.email },
    store: x.store_id ? { id: x.store_id, name: x.store } : null,
    source: x.source,
    takenAt: iso(x.claimed_at)!,
    usableUntil: iso(x.usable_until),
    states: statesOf(x),
    discountInr: x.discount_inr,
  }))
}

/** A coupon the owner of a store took. */
export interface StoreCoupon {
  claimId: string
  couponId: string
  code: string
  takenAt: string
  usableUntil: string | null
  benefits: { benefit: CouponBenefit; state: UseState }[]
  discountInr: number
}

/** What the store's owners took, newest first. */
export async function storeCoupons(tenantId: string): Promise<StoreCoupon[]> {
  const r = await controlPlanePool().query(
    `SELECT c.id, c.coupon_id, c.claimed_at, c.usable_until, p.code, p.benefits, ${USES}
       FROM platform_coupon_claims c
       JOIN platform_coupons p ON p.id = c.coupon_id
       LEFT JOIN platform_coupon_uses u ON u.claim_id = c.id AND u.state <> 'released'
      WHERE c.owner_id IN (SELECT owner_id FROM owner_tenants WHERE tenant_id = $1)
      GROUP BY c.id, p.id
      ORDER BY c.claimed_at DESC, c.id`,
    [tenantId]
  )
  return r.rows.map(x => {
    const states = statesOf(x)
    return {
      claimId: x.id,
      couponId: x.coupon_id,
      code: x.code,
      takenAt: iso(x.claimed_at)!,
      usableUntil: iso(x.usable_until),
      benefits: (x.benefits as CouponBenefit[]).map((benefit, i) => ({ benefit, state: states[i] })),
      discountInr: x.discount_inr,
    }
  })
}

/** Today's prices of what a coupon can lower. */
export async function couponPrices(): Promise<CouponPrices> {
  const [plans, catalog, messaging] = await Promise.all([computePlans(), getCatalog(), getMessagingAddonPricing()])
  // A platform without server prices yet counts the plan's fee alone.
  const month = (x: PlanOption) => {
    try {
      return { monthlyInr: planMonth(x, catalog).total, servers: true }
    } catch {
      return { monthlyInr: x.monthlyPriceInr, servers: false }
    }
  }
  return {
    designInr: { ai: DESIGN_PRICES.ai.priceInr, theme: DESIGN_PRICES.theme.priceInr },
    plans: plans.map(x => ({ slug: x.slug, name: x.name, ...month(x) })),
    addonInr: { messaging_addon: messaging.priceInr, ad_free: AD_FREE_PRICE_INR, showcase_site: SHOWCASE_PRICES_INR.showcase_site, showcase_multilingual: SHOWCASE_PRICES_INR.showcase_multilingual },
  }
}

// ── Changes ──────────────────────────────────────────────────────────────────

/** Who makes a change, for the audit log. */
export interface CouponStaff {
  userId: string
  email: string
  request: Request
}

export interface CouponRefused {
  ok: false
  status: number
  error: string
  problem: CouponProblem
  /** The field at fault, as 'benefits.0.percentOff'. */
  field?: string
  taken?: number
}
type Changed = { ok: true; coupon: PlatformCoupon; was?: PlatformCoupon } | CouponRefused

const refused = (status: number, problem: CouponProblem, error: string, more: { field?: string; taken?: number } = {}): CouponRefused => ({ ok: false, status, problem, error, ...more })
const gone = () => refused(404, 'gone', 'No such coupon')
const codeTaken = () => refused(409, 'codeTaken', 'Another coupon has this code', { field: 'code' })

type Parsed = { ok: true; input: CouponInput } | CouponRefused

function parse(body: unknown): Parsed {
  const r = CouponInput.safeParse(body)
  if (r.success) return { ok: true, input: r.data }
  const [field, problem] = Object.entries(couponProblems(r.error))[0]
  return refused(400, problem, `Check the coupon${field ? `: ${field}` : ''}`, { field })
}

/** A plan that isn't there would leave the owner with a coupon that fits nothing. */
async function unknownPlan(benefits: CouponBenefit[]): Promise<CouponRefused | null> {
  const chosen = benefits.map(b => (b.kind === 'plan' ? (b.plans ?? []) : []))
  if (!chosen.some(x => x.length)) return null
  const real = new Set((await listPlans()).map(x => x.slug))
  const at = chosen.findIndex(x => x.some(slug => !real.has(slug)))
  return at < 0 ? null : refused(400, 'planUnknown', 'No such plan', { field: `benefits.${at}.plans` })
}

const columns = (c: CouponInput) => [
  c.code, c.name, c.note, JSON.stringify(c.benefits), c.startsOn && dayStart(c.startsOn), c.endsOn && dayEnd(c.endsOn), c.maxClaims, c.useWithinDays, c.audience, c.region, c.emails, c.offered,
]

const audit = (by: CouponStaff, action: string, c: { id: string; code: string }, summary: string, metadata: Record<string, unknown> = {}) =>
  controllerAudit({ actorId: by.userId, actorEmail: by.email, action, entityType: 'platform_coupon', entityId: c.id, summary, metadata: { code: c.code, ...metadata }, request: by.request })

/** How the audit log keeps a coupon: its addresses only by number. */
const kept = (c: PlatformCoupon) => ({ ...asInput(c), emails: c.emails?.length ?? null })
const KEPT = ['code', 'name', 'note', 'benefits', 'startsOn', 'endsOn', 'maxClaims', 'useWithinDays', 'audience', 'region', 'emails', 'offered'] as const

export async function createCoupon(body: unknown, by: CouponStaff): Promise<Changed> {
  const p = parse(body)
  if (!p.ok) return p
  const wrong = await unknownPlan(p.input.benefits)
  if (wrong) return wrong
  const row = (
    await controlPlanePool().query(
      `INSERT INTO platform_coupons (code, name, note, benefits, starts_at, ends_at, max_claims, use_within_days, audience, region, emails, offered, created_by)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12, $13) ON CONFLICT (code) DO NOTHING RETURNING *`,
      [...columns(p.input), by.userId]
    )
  ).rows[0]
  if (!row) return codeTaken()
  const coupon = toCoupon(row)
  await audit(by, 'create', coupon, `Coupon ${coupon.code} made`, { coupon: kept(coupon) })
  return { ok: true, coupon }
}

/** Runs `change` with the coupon's row locked and the number of owners who took it. */
async function locked(id: string, change: (client: PoolClient, now: PlatformCoupon, taken: number) => Promise<Changed>): Promise<Changed> {
  const client = await controlPlanePool().connect()
  try {
    await client.query('BEGIN')
    const row = (await client.query(`SELECT * FROM platform_coupons WHERE id = $1 FOR UPDATE`, [id])).rows[0]
    const taken = row ? Number((await client.query(`SELECT count(*)::int AS n FROM platform_coupon_claims WHERE coupon_id = $1`, [id])).rows[0].n) : 0
    const r = row ? await change(client, toCoupon(row), taken) : gone()
    await client.query(r.ok ? 'COMMIT' : 'ROLLBACK')
    return r
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

/** Changes the fields in `patch`. Once an owner took it, its code and benefits stay, and its limit covers them all. */
export async function updateCoupon(id: string, patch: object, by: CouponStaff): Promise<Changed> {
  let r: Changed
  try {
    r = await locked(id, async (client, now, taken) => {
      const p = parse({ ...asInput(now), ...patch })
      if (!p.ok) return p
      const c = p.input
      const otherBenefits = !sameBenefits(c.benefits, now.benefits)
      if (taken && (c.code !== now.code || otherBenefits)) return refused(409, 'locked', 'An owner took this coupon: its code and what it gives can no longer change', { field: c.code !== now.code ? 'code' : 'benefits', taken })
      if (c.maxClaims != null && c.maxClaims < taken) return refused(409, 'fewerThanTaken', 'More owners than that took it already', { field: 'maxClaims', taken })
      const wrong = otherBenefits ? await unknownPlan(c.benefits) : null
      if (wrong) return wrong
      const row = (
        await client.query(
          `UPDATE platform_coupons
              SET code = $1, name = $2, note = $3, benefits = $4::jsonb, starts_at = $5, ends_at = $6, max_claims = $7, use_within_days = $8,
                  audience = $9, region = $10, emails = $11, offered = $12, updated_at = now()
            WHERE id = $13 RETURNING *`,
          [...columns(c), id]
        )
      ).rows[0]
      return { ok: true, coupon: toCoupon(row), was: now }
    })
  } catch (e) {
    if ((e as { code?: string }).code === '23505') return codeTaken()
    throw e
  }
  if (!r.ok || !r.was) return r
  const { was, coupon } = r
  const diff = diffOf<Record<string, unknown>>(kept(was), kept(coupon), [...KEPT])
  const newAddresses = (coupon.emails ?? []).filter(e => !was.emails?.includes(e)).length
  if (Object.keys(diff).length || newAddresses) await audit(by, 'update', coupon, `Coupon ${coupon.code} changed`, { diff, ...(newAddresses ? { newAddresses } : {}) })
  return r
}

const STATUS_WORDS: Record<CouponStatus, string> = { active: 'goes on', paused: 'paused', ended: 'ended' }

/** Pauses it, lets it go on, or ends it for good. Owners who took it keep it in every case. */
export async function setCouponStatus(id: string, status: CouponStatus, by: CouponStaff): Promise<Changed> {
  const r = await locked(id, async (client, now) => {
    if (now.status === status) return { ok: true, coupon: now }
    if (now.status === 'ended') return refused(409, 'ended', 'This coupon has ended')
    const row = (await client.query(`UPDATE platform_coupons SET status = $2, updated_at = now() WHERE id = $1 RETURNING *`, [id, status])).rows[0]
    return { ok: true, coupon: toCoupon(row), was: now }
  })
  if (r.ok && r.was) await audit(by, 'update', r.coupon, `Coupon ${r.coupon.code} ${STATUS_WORDS[status]}`, { diff: { status: { from: r.was.status, to: status } } })
  return r
}

/** Deletes a coupon nobody took. */
export async function deleteCoupon(id: string, by: CouponStaff): Promise<Changed> {
  const r = await locked(id, async (client, now, taken) => {
    if (taken) return refused(409, 'taken', 'An owner took this coupon: end it instead', { taken })
    await client.query(`DELETE FROM platform_coupons WHERE id = $1`, [id])
    return { ok: true, coupon: now }
  })
  if (r.ok) await audit(by, 'delete', r.coupon, `Coupon ${r.coupon.code} deleted`, { coupon: kept(r.coupon) })
  return r
}
