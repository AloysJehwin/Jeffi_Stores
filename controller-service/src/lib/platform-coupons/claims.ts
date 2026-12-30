import 'server-only'
import type { PoolClient } from 'pg'
import { controlPlanePool } from '@/lib/tenant-registry'
import { rechargeWallet } from '@/lib/payments/wallet'
import { ownerDraftRegion } from '@controller/lib/region/draft-region'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { COUPON_CODE, cleanCouponCode, type CouponBenefit, type CouponRefusal, type CouponSource, type OwnerCoupon, type PlatformCoupon } from './types'

// An owner's coupons: taking a code (once per owner, under the coupon's own rules), and its benefits on a purchase. A
// benefit is held while the payment it lowers is open (`ref` names that payment), then used, or released when the
// payment never comes: idx_platform_coupon_uses_open lets one purchase at a time have it.

type Q = Pick<PoolClient, 'query'>

export function toCoupon(r: Record<string, any>): PlatformCoupon {
  const at = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    note: r.note ?? null,
    benefits: r.benefits ?? [],
    status: r.status,
    startsAt: at(r.starts_at),
    endsAt: at(r.ends_at),
    maxClaims: r.max_claims ?? null,
    useWithinDays: r.use_within_days ?? null,
    audience: r.audience,
    region: r.region,
    emails: r.emails ?? null,
    offered: !!r.offered,
    createdAt: at(r.created_at)!,
    updatedAt: at(r.updated_at)!,
  }
}

export interface CouponOwner {
  email: string
  india: boolean
  /** Has paid a plan or an add-on before. */
  paid: boolean
  /** The owner's store: a running one before one still being set up. */
  store: { id: string; running: boolean } | null
}

async function couponOwner(ownerId: string, q: Q): Promise<CouponOwner | null> {
  const r = (
    await q.query(
      `SELECT o.email, s.id AS store, s.status,
              EXISTS (SELECT 1 FROM owner_tenants ot JOIN billing_charges c ON c.tenant_id = ot.tenant_id
                       WHERE ot.owner_id = o.id AND c.amount_paise > c.refunded_paise) AS paid
         FROM owners o
         LEFT JOIN LATERAL (SELECT t.id, t.status FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id
                             WHERE ot.owner_id = o.id ORDER BY (t.status = 'active') DESC, ot.created_at LIMIT 1) s ON true
        WHERE o.id = $1`,
      [ownerId]
    )
  ).rows[0]
  if (!r) return null
  const region = r.store ? await readTenantRegion(r.store) : await ownerDraftRegion(ownerId)
  return { email: String(r.email ?? '').toLowerCase(), india: region.isIndia, paid: !!r.paid, store: r.store ? { id: r.store, running: r.status === 'active' } : null }
}

/** Why this owner can't take the coupon now; null when they can. `claims`: owners who took it already. */
export function whyNot(c: PlatformCoupon, o: CouponOwner, claims: number, now = Date.now()): CouponRefusal | null {
  if (c.status !== 'active' || (c.endsAt && Date.parse(c.endsAt) <= now)) return 'ended'
  if (c.startsAt && Date.parse(c.startsAt) > now) return 'notStarted'
  if (c.emails && !c.emails.some(e => e.toLowerCase() === o.email)) return 'notForYou'
  if (c.region !== 'any' && (c.region === 'india') !== o.india) return 'region'
  if (c.audience === 'new' && o.paid) return 'notNew'
  if (c.maxClaims != null && claims >= c.maxClaims) return 'usedUp'
  return null
}

/** A rule of the coupon's own that keeps somebody out, however many still have it. */
export type CouponMiss = Extract<CouponRefusal, 'notForYou' | 'region' | 'notNew'>

/** Whether a person could take the coupon, for campaigns that send its code; null when they can. Somebody without an account can, unless it names others. */
export async function couponMisses(c: PlatformCoupon, ownerIds: string[], addresses: string[]): Promise<CouponMiss | null> {
  if (!c.emails && c.region === 'any' && c.audience !== 'new') return null
  let miss: CouponMiss | null = null
  for (const id of ownerIds) {
    const owner = await couponOwner(id, controlPlanePool())
    if (!owner) continue
    const why = whyNot(c, owner, 0)
    if (why !== 'notForYou' && why !== 'region' && why !== 'notNew') return null
    miss ??= why
  }
  if (miss || !c.emails) return miss
  return c.emails.some(e => addresses.includes(e.toLowerCase())) ? null : 'notForYou'
}

const CLAIMS = `SELECT c.id, c.usable_until, p.code, p.benefits,
    COALESCE(jsonb_object_agg(u.benefit, u.state) FILTER (WHERE u.id IS NOT NULL), '{}'::jsonb) AS uses
  FROM platform_coupon_claims c JOIN platform_coupons p ON p.id = c.coupon_id
  LEFT JOIN platform_coupon_uses u ON u.claim_id = c.id AND u.state <> 'released'`
const CLAIMS_ORDER = `GROUP BY c.id, p.code, p.benefits ORDER BY c.claimed_at DESC, c.id`

const toOwnerCoupon = (r: Record<string, any>): OwnerCoupon => ({
  claimId: r.id,
  code: r.code,
  usableUntil: r.usable_until ? new Date(r.usable_until).toISOString() : null,
  benefits: (r.benefits as CouponBenefit[]).map((benefit, i) => ({ benefit, state: r.uses[i] ?? 'open' })),
})

/** Every coupon the owner took, newest first. */
export async function ownerCoupons(ownerId: string, q: Q = controlPlanePool()): Promise<OwnerCoupon[]> {
  return (await q.query(`${CLAIMS} WHERE c.owner_id = $1 ${CLAIMS_ORDER}`, [ownerId])).rows.map(toOwnerCoupon)
}

const running = (c: OwnerCoupon, now = Date.now()) => !c.usableUntil || Date.parse(c.usableUntil) > now

export type Taken = { ok: true; coupon: OwnerCoupon } | { ok: false; reason: CouponRefusal }

/** Takes a typed code for the owner. A code they already hold answers with it again while something of it is left. */
export async function takeCoupon(o: { ownerId: string; code: string; from: CouponSource }): Promise<Taken> {
  const code = cleanCouponCode(o.code)
  if (!COUPON_CODE.test(code)) return { ok: false, reason: 'unknown' }
  const pool = controlPlanePool()
  const owner = await couponOwner(o.ownerId, pool)
  if (!owner) return { ok: false, reason: 'notForYou' }
  const client = await pool.connect()
  let taken: Taken
  try {
    await client.query('BEGIN')
    // The row lock makes two owners at the limit take turns.
    const row = (await client.query(`SELECT * FROM platform_coupons WHERE code = $1 FOR UPDATE`, [code])).rows[0]
    const mine = row && (await client.query(`${CLAIMS} WHERE c.owner_id = $1 AND c.coupon_id = $2 ${CLAIMS_ORDER}`, [o.ownerId, row.id])).rows[0]
    if (!row) taken = { ok: false, reason: 'unknown' }
    else if (mine) {
      const coupon = toOwnerCoupon(mine)
      taken = running(coupon) && coupon.benefits.some(b => b.state !== 'used') ? { ok: true, coupon } : { ok: false, reason: 'taken' }
    } else {
      const coupon = toCoupon(row)
      const claims = Number((await client.query(`SELECT count(*)::int AS n FROM platform_coupon_claims WHERE coupon_id = $1`, [row.id])).rows[0].n)
      const reason = whyNot(coupon, owner, claims)
      if (reason) taken = { ok: false, reason }
      else {
        const claim = (
          await client.query(
            `INSERT INTO platform_coupon_claims (coupon_id, owner_id, tenant_id, source, usable_until)
             VALUES ($1, $2, $3, $4, now() + make_interval(days => $5::int)) RETURNING id, usable_until`,
            [row.id, o.ownerId, owner.store?.id ?? null, o.from, coupon.useWithinDays]
          )
        ).rows[0]
        taken = { ok: true, coupon: toOwnerCoupon({ ...claim, code, benefits: coupon.benefits, uses: {} }) }
      }
    }
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
  if (!taken.ok || !owner.store?.running || !taken.coupon.benefits.some(b => b.benefit.kind === 'wallet_credit' && b.state !== 'used')) return taken
  await creditWalletCoupons(o.ownerId, owner.store.id)
  const claimId = taken.coupon.claimId
  return { ok: true, coupon: (await ownerCoupons(o.ownerId)).find(c => c.claimId === claimId) ?? taken.coupon }
}

/** Gives a coupon back while nothing of it is held or used. */
export async function dropCoupon(ownerId: string, claimId: string): Promise<boolean> {
  const r = await controlPlanePool().query(
    `DELETE FROM platform_coupon_claims c WHERE c.id = $1 AND c.owner_id = $2
        AND NOT EXISTS (SELECT 1 FROM platform_coupon_uses u WHERE u.claim_id = c.id AND u.state <> 'released')`,
    [claimId, ownerId]
  )
  return !!r.rowCount
}

/** The newest offered coupon this owner could take and hasn't, for the portal to offer by itself. */
export async function couponOffer(ownerId: string): Promise<PlatformCoupon | null> {
  const pool = controlPlanePool()
  const rows = (
    await pool.query(
      `SELECT p.*, (SELECT count(*)::int FROM platform_coupon_claims c WHERE c.coupon_id = p.id) AS claims
         FROM platform_coupons p
        WHERE p.offered AND p.status = 'active' AND (p.starts_at IS NULL OR p.starts_at <= now()) AND (p.ends_at IS NULL OR p.ends_at > now())
          AND NOT EXISTS (SELECT 1 FROM platform_coupon_claims c WHERE c.coupon_id = p.id AND c.owner_id = $1)
        ORDER BY p.created_at DESC LIMIT 20`,
      [ownerId]
    )
  ).rows
  const owner = rows.length ? await couponOwner(ownerId, pool) : null
  const row = owner && rows.find(r => !whyNot(toCoupon(r), owner, Number(r.claims)))
  return row ? toCoupon(row) : null
}

// ── Its benefits on a purchase ───────────────────────────────────────────────

export interface FittingBenefit {
  claimId: string
  /** The benefit's place in the coupon. */
  index: number
  code: string
  benefit: CouponBenefit
  /** What `worth` made of it, in rupees. */
  offInr: number
}

/** The owner's benefit worth most on a purchase (`worth` in rupees, 0 = doesn't fit). One held for `ref` (or one of several) or an open one. */
export async function benefitFor(ownerId: string, worth: (b: CouponBenefit) => number, ref?: string | readonly string[]): Promise<FittingBenefit | null> {
  const refs = typeof ref === 'string' ? [ref] : (ref ?? [])
  const own = refs.length ? ((await controlPlanePool().query(`SELECT claim_id, benefit FROM platform_coupon_uses WHERE ref = ANY($1::text[]) AND state = 'held'`, [refs])).rows as { claim_id: string; benefit: number }[]) : []
  let best: FittingBenefit | null = null
  for (const c of await ownerCoupons(ownerId)) {
    if (!running(c)) continue
    c.benefits.forEach((b, index) => {
      if (b.state === 'used' || (b.state === 'held' && !own.some(u => u.claim_id === c.claimId && u.benefit === index))) return
      const offInr = worth(b.benefit)
      if (offInr > (best?.offInr ?? 0)) best = { claimId: c.claimId, index, code: c.code, benefit: b.benefit, offInr }
    })
  }
  return best
}

/**
 * Holds a benefit for the payment `ref`. A held one moves to the newer payment (`from`: only from that one). Null when
 * another payment has it or it is used.
 */
export async function holdBenefit(
  o: { claimId: string; index: number; benefit: CouponBenefit; ref: string; from?: string; tenantId?: string | null; listInr: number; offInr: number },
  q: Q = controlPlanePool()
): Promise<string | null> {
  const r = await q.query(
    `INSERT INTO platform_coupon_uses (claim_id, benefit, kind, terms, tenant_id, state, list_inr, discount_inr, ref)
     VALUES ($1, $2, $3, $4::jsonb, $5, 'held', $6, $7, $8)
     ON CONFLICT (claim_id, benefit) WHERE (state <> 'released') DO UPDATE
        SET ref = EXCLUDED.ref, tenant_id = COALESCE(EXCLUDED.tenant_id, platform_coupon_uses.tenant_id), list_inr = EXCLUDED.list_inr,
            discount_inr = EXCLUDED.discount_inr, terms = EXCLUDED.terms, held_at = now()
      WHERE platform_coupon_uses.state = 'held' AND platform_coupon_uses.ref IN ($8, $9)
     RETURNING id`,
    [o.claimId, o.index, o.benefit.kind, JSON.stringify(o.benefit), o.tenantId ?? null, o.listInr, o.offInr, o.ref, o.from ?? o.ref]
  )
  return (r.rows[0]?.id as string | undefined) ?? null
}

/** The payment came: what it held is used. True when this call did it. */
export async function markBenefitsUsed(ref: string, q: Q = controlPlanePool()): Promise<boolean> {
  return !!(await q.query(`UPDATE platform_coupon_uses SET state = 'used', used_at = now() WHERE ref = $1 AND state = 'held'`, [ref])).rowCount
}

/** The payment won't come: what it held is open again. */
export async function releaseBenefits(ref: string, q: Q = controlPlanePool()): Promise<boolean> {
  return !!(await q.query(`UPDATE platform_coupon_uses SET state = 'released' WHERE ref = $1 AND state = 'held'`, [ref])).rowCount
}

/** Puts the credit of the owner's coupons into their store's wallet, each once. Returns the rupees. */
export async function creditWalletCoupons(ownerId: string, tenantId: string): Promise<number> {
  let inr = 0
  for (const c of await ownerCoupons(ownerId)) {
    for (const [index, b] of c.benefits.entries()) {
      if (b.benefit.kind !== 'wallet_credit' || b.state === 'used' || (b.state === 'open' && !running(c))) continue
      const amountInr = b.benefit.amountInr
      const ref = `coupon:${c.claimId}:${index}`
      if (!(await holdBenefit({ claimId: c.claimId, index, benefit: b.benefit, ref, tenantId, listInr: amountInr, offInr: amountInr }))) continue
      // The ledger takes one entry a ref, so a run that stopped here is only finished.
      const r = await rechargeWallet({ tenantId, amountInr, note: `Coupon ${c.code}`, externalRef: ref })
      if (!r.ok) continue
      await markBenefitsUsed(ref)
      inr += amountInr
    }
  }
  return inr
}

/** Daily: wallet credit waiting for a store that runs by now. */
export async function sweepWalletCoupons(): Promise<number> {
  const rows = (
    await controlPlanePool().query(
      `SELECT DISTINCT ON (c.owner_id) c.owner_id, t.id AS tenant_id
         FROM platform_coupon_claims c
         JOIN platform_coupons p ON p.id = c.coupon_id AND p.benefits @> '[{"kind":"wallet_credit"}]'
         JOIN owner_tenants ot ON ot.owner_id = c.owner_id
         JOIN tenants t ON t.id = ot.tenant_id AND t.status = 'active'
        WHERE NOT EXISTS (SELECT 1 FROM platform_coupon_uses u WHERE u.claim_id = c.id AND u.kind = 'wallet_credit' AND u.state = 'used')
        ORDER BY c.owner_id, ot.created_at`
    )
  ).rows as { owner_id: string; tenant_id: string }[]
  let inr = 0
  for (const r of rows) inr += await creditWalletCoupons(r.owner_id, r.tenant_id).catch(e => (console.error('[coupons] wallet credit failed:', (e as Error).message), 0))
  return inr
}
