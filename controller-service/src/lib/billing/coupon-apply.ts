import 'server-only'
import crypto from 'crypto'
import { controlPlanePool } from '@/lib/tenant-registry'
import { benefitFor, holdBenefit, ownerCoupons, releaseBenefits, markBenefitsUsed, type FittingBenefit } from '@controller/lib/platform-coupons/claims'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'
import { platformPay } from '@controller/lib/region/intl-billing'
import { storeTerms } from '@controller/lib/region/country-prices'
import { couponsApply } from './currency'
import { addMonths, type LineCoupon } from './coupon-math'
import { addonWorthInr, firstCheckoutCoupons, isCouponAddon, planSlugOf, planWorthInr, workspaceOwner } from './coupons'
import { extendEntitlements } from './entitlements'
import { getOpenLine, listLines, listPricePaise, toLine, type BillingLine, type LineKind } from './lines'
import { applyChange, currentSubscription, isPaying, type BillingSubscription } from './subscription'

// What a coupon the owner holds does to a workspace after its first checkout: on a line they pay already its share of
// the next charges goes back (the hold's ref is `line:<id>`, used when the first share is booked); an add-on they
// don't have runs free for its months as a trial that ends by itself (used at once); a store's first checkout not paid
// yet is made again to hold it. Showcase coupons need a site: the only one, or the one the owner picks.

const months = (b: CouponBenefit) => (b.kind === 'plan' || b.kind === 'addon' ? b.months : 0)
const SITE_KINDS: readonly LineKind[] = ['showcase_site', 'showcase_multilingual']
const r2 = (n: number) => Math.round(n * 100) / 100

const lineCoupon = (b: FittingBenefit, ref: string, o: { monthsLeft: number; freeUntil?: string }): LineCoupon => ({
  code: b.code,
  claimId: b.claimId,
  index: b.index,
  benefit: b.benefit,
  monthsLeft: o.monthsLeft,
  ...(o.freeUntil ? { freeUntil: o.freeUntil } : {}),
  ref,
})

async function inTx<T>(fn: (c: import('pg').PoolClient) => Promise<T | null>): Promise<T | null> {
  const client = await controlPlanePool().connect()
  try {
    await client.query('BEGIN')
    const out = await fn(client)
    await client.query(out === null ? 'ROLLBACK' : 'COMMIT')
    return out
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

/** A line the owner pays already: its next charges give the coupon's share back. */
async function attachToLine(tenantId: string, line: BillingLine, b: FittingBenefit, listInr: number): Promise<boolean> {
  const ref = `line:${line.id}`
  const done = await inTx(async c => {
    const r = await c.query(`UPDATE billing_lines SET coupon = $2::jsonb, updated_at = now() WHERE id = $1 AND coupon IS NULL AND status = 'active' RETURNING id`, [
      line.id,
      JSON.stringify(lineCoupon(b, ref, { monthsLeft: months(b.benefit) })),
    ])
    if (!r.rowCount) return null
    return (await holdBenefit({ claimId: b.claimId, index: b.index, benefit: b.benefit, ref, tenantId, listInr: r2(listInr), offInr: r2(b.offInr) }, c)) ? true : null
  })
  return !!done
}

/** An add-on the workspace doesn't pay for: free until the coupon's months end, nothing to approve. Its own trial runs on to then. */
async function startTrial(tenantId: string, kind: LineKind, ref: string, line: BillingLine | null, b: FittingBenefit, pricePaise: number): Promise<boolean> {
  const id = line?.id ?? crypto.randomUUID()
  const holdRef = `line:${id}`
  const until = Math.max(addMonths(Date.now(), months(b.benefit)), line?.trialEndsAt ? Date.parse(line.trialEndsAt) : 0)
  const coupon = JSON.stringify(lineCoupon(b, holdRef, { monthsLeft: 0, freeUntil: new Date(until).toISOString() }))
  const done = await inTx(async c => {
    const r = line
      ? await c.query(
          `UPDATE billing_lines SET trial_ends_at = $2, coupon = $3::jsonb, last_notice = NULL, updated_at = now() WHERE id = $1 AND status = 'trial' AND coupon IS NULL RETURNING *`,
          [id, new Date(until).toISOString(), coupon]
        )
      : await c.query(
          `INSERT INTO billing_lines (id, tenant_id, kind, ref, amount_paise, status, trial_ends_at, coupon)
           VALUES ($1, $2, $3, $4, $5, 'trial', $6, $7::jsonb)
           ON CONFLICT (tenant_id, kind, ref) WHERE status <> 'ended' DO NOTHING RETURNING *`,
          [id, tenantId, kind, ref, Math.round(pricePaise), new Date(until).toISOString(), coupon]
        )
    if (!r.rowCount) return null
    const listInr = (pricePaise * months(b.benefit)) / 100
    if (!(await holdBenefit({ claimId: b.claimId, index: b.index, benefit: b.benefit, ref: holdRef, tenantId, listInr: r2(listInr), offInr: r2(b.offInr) }, c))) return null
    await markBenefitsUsed(holdRef, c)
    await extendEntitlements(tenantId, [toLine(r.rows[0])], new Date(until), c)
    return true
  })
  return !!done
}

/** The owner's open benefit `claimId`/`index`, when it fits (`worth` > 0). */
async function pickBenefit(ownerId: string, pick: { claimId: string; index: number }, worth: (b: CouponBenefit) => number): Promise<FittingBenefit | null> {
  const c = (await ownerCoupons(ownerId)).find(x => x.claimId === pick.claimId)
  const b = c?.benefits[pick.index]
  if (!c || !b || b.state !== 'open' || (c.usableUntil && Date.parse(c.usableUntil) <= Date.now())) return null
  const offInr = worth(b.benefit)
  return offInr > 0 ? { claimId: c.claimId, index: pick.index, code: c.code, benefit: b.benefit, offInr } : null
}

/**
 * An add-on coupon on one add-on of the workspace (a Showcase one on a site): its share back when it is paid already,
 * otherwise a free trial. Multilingual has no trial (it needs a paid subscription to run): its coupon waits until the
 * owner turns it on. False when nothing fits or the line is waiting for a payment.
 */
export async function takeAddonCoupon(tenantId: string, target: { kind: LineKind; ref: string }, pick?: { claimId: string; index: number }): Promise<boolean> {
  const ownerId = await workspaceOwner(tenantId)
  if (!ownerId || !isCouponAddon(target.kind)) return false
  // Coupons count their worth in rupees: a store abroad billed in its own currency gets none for now.
  const pay = await platformPay(tenantId)
  if (pay === 'ask' || (pay === 'card' && !couponsApply((await storeTerms(tenantId)).currency))) return false
  const line = await getOpenLine(tenantId, target.kind, target.ref)
  if (line?.coupon) return false
  const price = line?.amountPaise || (await listPricePaise(target.kind, tenantId))
  if (!(price > 0)) return false
  const worth = (x: CouponBenefit) => addonWorthInr(x, target.kind, price)
  const b = pick ? await pickBenefit(ownerId, pick, worth) : await benefitFor(ownerId, worth)
  if (!b) return false
  if (line?.status === 'active') return isPaying(await currentSubscription(tenantId)) && attachToLine(tenantId, line, b, (price * months(b.benefit)) / 100)
  if (target.kind === 'showcase_multilingual' || (line && line.status !== 'trial')) return false
  return startTrial(tenantId, target.kind, target.ref, line, b, price)
}

/** A store's first checkout not paid yet holds a coupon it doesn't: made again (the old link is given up). */
async function refreshFirstCheckout(tenantId: string, ownerId: string, cur: BillingSubscription, lines: readonly BillingLine[]): Promise<number> {
  if (!couponsApply(cur.currency)) return 0
  const mine = lines.filter(l => l.subscriptionId === cur.id && l.status === 'awaiting_payment').map(l => ({ kind: l.kind, ref: l.ref, amountPaise: l.amountPaise }))
  const c = await firstCheckoutCoupons({ tenantId, interval: cur.interval, lines: mine, replaces: cur.id })
  if (!c) return 0
  const held = (await controlPlanePool().query<{ claim_id: string; benefit: number }>(`SELECT claim_id, benefit FROM platform_coupon_uses WHERE ref = $1 AND state = 'held'`, [cur.id])).rows
  if (c.holds.every(h => held.some(x => x.claim_id === h.claimId && x.benefit === h.index))) return 0
  const owner = (await controlPlanePool().query<{ email: string; name: string | null }>(`SELECT email, name FROM owners WHERE id = $1`, [ownerId])).rows[0]
  if (!owner?.email) return 0
  await applyChange(tenantId, { add: mine, interval: cur.interval, immediate: true, firstCoupons: true }, { email: owner.email, name: owner.name })
  return 1
}

/** Applies what the owner's coupons can do to a workspace now. Returns how many it applied. */
export async function applyCoupons(tenantId: string): Promise<number> {
  const ownerId = await workspaceOwner(tenantId)
  // Paying from abroad is off: the coupon waits with the payment.
  if (!ownerId || (await platformPay(tenantId)) === 'ask') return 0
  const cur = await currentSubscription(tenantId)
  const lines = await listLines(tenantId)
  if (cur?.status === 'created' && cur.isCurrent && !cur.replacesId && lines.some(l => l.subscriptionId === cur.id && l.kind === 'store_plan' && l.status === 'awaiting_payment')) {
    return refreshFirstCheckout(tenantId, ownerId, cur, lines)
  }
  let n = 0
  const plan = lines.find(l => l.kind === 'store_plan' && l.status === 'active')
  if (plan && !plan.coupon && plan.amountPaise > 0 && isPaying(cur)) {
    const slug = (await planSlugOf(tenantId)) ?? ''
    const b = await benefitFor(ownerId, x => planWorthInr(x, { slug, monthlyPaise: plan.amountPaise }, cur!.interval))
    if (b && (await attachToLine(tenantId, plan, b, (plan.amountPaise * months(b.benefit)) / 100))) n++
  }
  const store = (await controlPlanePool().query<{ status: string; store_request: string | null }>(`SELECT status, store_request FROM tenants WHERE id = $1`, [tenantId])).rows[0]
  // Store add-ons once the store runs (a trial before it would run out unused).
  if (plan && store?.status === 'active' && !store.store_request) {
    for (const kind of ['ad_free', 'messaging_addon'] as const) {
      const have = lines.find(l => l.kind === kind)
      if (await takeAddonCoupon(tenantId, { kind, ref: have?.ref ?? (kind === 'messaging_addon' ? 'both' : '') })) n++
    }
  }
  const sites = (await controlPlanePool().query<{ id: string }>(`SELECT id::text FROM showcase_sites WHERE tenant_id = $1`, [tenantId]).catch(() => ({ rows: [] }))).rows
  if (sites.length === 1) for (const kind of SITE_KINDS) if (await takeAddonCoupon(tenantId, { kind, ref: sites[0].id })) n++
  return n
}

/** After the owner takes a coupon: every workspace of theirs. */
export async function applyOwnerCoupons(ownerId: string): Promise<number> {
  const r = await controlPlanePool().query<{ tenant_id: string }>(`SELECT tenant_id FROM owner_tenants WHERE owner_id = $1 ORDER BY created_at`, [ownerId])
  let n = 0
  for (const t of r.rows) n += await applyCoupons(t.tenant_id).catch(e => (console.error('[coupons] not applied:', (e as Error).message), 0))
  return n
}

/** Holds on lines that ended before their first share: the benefit is the owner's again. */
async function releaseEndedHolds(): Promise<number> {
  const r = await controlPlanePool().query<{ ref: string }>(
    `SELECT DISTINCT u.ref FROM platform_coupon_uses u
      WHERE u.state = 'held' AND u.ref LIKE 'line:%'
        AND NOT EXISTS (SELECT 1 FROM billing_lines l WHERE 'line:' || l.id::text = u.ref AND l.status <> 'ended' AND l.coupon->>'ref' = u.ref)`
  )
  let n = 0
  for (const { ref } of r.rows) if (await releaseBenefits(ref)) n++
  return n
}

/** Daily: coupons owners hold that fit a workspace by now, and holds whose line has gone. */
export async function sweepCoupons(): Promise<number> {
  await releaseEndedHolds()
  const r = await controlPlanePool().query<{ tenant_id: string }>(
    `SELECT DISTINCT ot.tenant_id FROM platform_coupon_claims c
       JOIN platform_coupons p ON p.id = c.coupon_id AND (p.benefits @> '[{"kind":"plan"}]' OR p.benefits @> '[{"kind":"addon"}]')
       JOIN owner_tenants ot ON ot.owner_id = c.owner_id
      WHERE (c.usable_until IS NULL OR c.usable_until > now())`
  )
  let n = 0
  for (const t of r.rows) n += await applyCoupons(t.tenant_id).catch(e => (console.error('[coupons] not applied:', (e as Error).message), 0))
  return n
}

export interface SiteCouponPick {
  claimId: string
  index: number
  code: string
  kind: 'showcase_site' | 'showcase_multilingual'
  months: number
  /** Sites it can go on (Multilingual: those paying for it). */
  sites: { id: string; name: string }[]
}

/** Showcase coupons the owner still has to place on a site (they place themselves only where there is one site). */
export async function siteCouponPicks(tenantId: string, now = Date.now()): Promise<SiteCouponPick[]> {
  const ownerId = await workspaceOwner(tenantId)
  if (!ownerId) return []
  const open = (await ownerCoupons(ownerId))
    .filter(c => !c.usableUntil || Date.parse(c.usableUntil) > now)
    .flatMap(c => c.benefits.map((b, index) => ({ c, b: b.benefit, state: b.state, index })))
    .filter(x => x.state === 'open' && x.b.kind === 'addon' && (x.b.addon === 'showcase_site' || x.b.addon === 'showcase_multilingual'))
  if (!open.length) return []
  // A site fits when its line has no coupon yet; Multilingual only where it is paid already.
  const sites = (
    await controlPlanePool().query<{ id: string; name: string; site: boolean; ml: boolean }>(
      `SELECT s.id::text, COALESCE(NULLIF(s.business->>'name', ''), s.slug) AS name,
              NOT EXISTS (SELECT 1 FROM billing_lines l WHERE l.tenant_id = s.tenant_id AND l.kind = 'showcase_site' AND l.ref = s.id::text AND l.status <> 'ended' AND l.coupon IS NOT NULL) AS site,
              EXISTS (SELECT 1 FROM billing_lines l WHERE l.tenant_id = s.tenant_id AND l.kind = 'showcase_multilingual' AND l.ref = s.id::text AND l.status = 'active' AND l.coupon IS NULL) AS ml
         FROM showcase_sites s WHERE s.tenant_id = $1 ORDER BY s.created_at, s.slug`,
      [tenantId]
    )
  ).rows
  const picks: SiteCouponPick[] = []
  for (const x of open) {
    if (x.b.kind !== 'addon') continue
    const kind = x.b.addon as SiteCouponPick['kind']
    const fit = sites.filter(s => (kind === 'showcase_site' ? s.site : s.ml)).map(s => ({ id: s.id, name: s.name }))
    if (fit.length) picks.push({ claimId: x.c.claimId, index: x.index, code: x.c.code, kind, months: x.b.months, sites: fit })
  }
  return picks
}
