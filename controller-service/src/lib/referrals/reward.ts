import { controlPlanePool } from '@/lib/tenant-registry'
import { RUPEE, exportValue } from '@jeffi/pricing'
import type { Pool } from './code'
import { MAX_REWARDED_PER_MONTH, referralRewards, type ReferralRewards } from './config'

// Pays a referral when the referred owner's first paid charge lands (billing/webhook.ts, store plan or Showcase:
// both are charges of the workspace subscription). Both sides are credited together, once each: the wallet's
// externalRef (`referral:<referred>:referrer|referee`) makes a repeat a no-op, so a retry after a half-finished
// run only completes it. A row that cannot be paid yet stays 'pending' with a note and is retried when the referrer
// next signs in (rewardPendingForReferrer) or the referred owner is charged again.
//   referrer_no_tenant: the referrer has no active store or workspace for the credit (it goes to their first active one)
//   monthly_cap: the referrer already earned MAX_REWARDED_PER_MONTH this month
//   referee_no_tenant / credit_failed: no workspace to credit the new owner, or the wallet refused

export type CreditWallet = (o: { tenantId: string; amountInr: number; category: 'goodwill_credit'; externalRef: string; note: string }) => Promise<{ ok: true; credited: boolean } | { ok: false; error: string }>

export interface RewardDeps {
  pool?: Pool
  credit?: CreditWallet
  now?: Date
  rewards?: ReferralRewards
}

export type RewardOutcome = 'rewarded' | 'pending' | 'void' | 'skipped'

const IST_MS = 5.5 * 60 * 60 * 1000

/** The start of the calendar month (IST) that contains `now`. */
export function monthStartIST(now: Date): Date {
  const ist = new Date(now.getTime() + IST_MS)
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_MS)
}

export const referralRef = (referredOwnerId: string, side: 'referrer' | 'referee') => `referral:${referredOwnerId}:${side}`

const FIRST_ACTIVE_TENANT = `SELECT t.id FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id
  WHERE ot.owner_id = $1 AND t.status = 'active' ORDER BY ot.created_at, ot.id LIMIT 1`

async function hold(pool: Pool, id: string, note: string): Promise<RewardOutcome> {
  await pool.query(`UPDATE owner_referrals SET note = $2 WHERE referred_owner_id = $1 AND status = 'pending'`, [id, note])
  return 'pending'
}

async function isActivePartner(pool: Pool, ownerId: string): Promise<boolean> {
  try {
    return ((await pool.query(`SELECT 1 FROM partners WHERE owner_id = $1 AND status = 'active'`, [ownerId])).rows.length ?? 0) > 0
  } catch {
    return false // the partner tables come with the release's schema
  }
}

/** Reward one referred owner's referral if it is still pending. `chargedTenantId`: the workspace that paid. */
export async function rewardReferral(referredOwnerId: string, opts: RewardDeps & { chargedTenantId?: string | null; chargeInr?: number } = {}): Promise<RewardOutcome> {
  const pool = opts.pool ?? controlPlanePool()
  const now = opts.now ?? new Date()
  const row = (await pool.query(`SELECT referrer_owner_id, status FROM owner_referrals WHERE referred_owner_id = $1`, [referredOwnerId])).rows[0]
  if (!row || row.status !== 'pending') return 'skipped'
  const referrer: string | null = row.referrer_owner_id
  if (!referrer || referrer === referredOwnerId) {
    await pool.query(`UPDATE owner_referrals SET status = 'void', note = 'no_referrer' WHERE referred_owner_id = $1 AND status = 'pending'`, [referredOwnerId])
    return 'void'
  }

  // An active partner earns commission on this merchant's payments instead (partners/accrual.ts), so no wallet credit for them.
  const partner = await isActivePartner(pool, referrer)
  let referrerTenant: string | undefined
  if (!partner) {
    const earned = Number((await pool.query(`SELECT count(*) AS n FROM owner_referrals WHERE referrer_owner_id = $1 AND status = 'rewarded' AND rewarded_at >= $2`, [referrer, monthStartIST(now).toISOString()])).rows[0]?.n ?? 0)
    if (earned >= MAX_REWARDED_PER_MONTH) return hold(pool, referredOwnerId, 'monthly_cap')
    referrerTenant = (await pool.query(FIRST_ACTIVE_TENANT, [referrer])).rows[0]?.id
    if (!referrerTenant) return hold(pool, referredOwnerId, 'referrer_no_tenant')
  }
  const refereeTenant: string | undefined = opts.chargedTenantId || (await pool.query(FIRST_ACTIVE_TENANT, [referredOwnerId])).rows[0]?.id
  if (!refereeTenant) return hold(pool, referredOwnerId, 'referee_no_tenant')

  const credit = opts.credit ?? ((await import('@/lib/payments/wallet')).creditWallet as CreditWallet)
  // Each side gets at most half the charge, so paying for a sock-puppet account never earns more credit than it cost.
  const cap = opts.chargeInr && opts.chargeInr > 0 ? Math.floor(opts.chargeInr / 2) : Infinity
  const cfg = opts.rewards ?? referralRewards()
  const referrerInr = partner ? 0 : Math.min(cfg.referrerInr, cap)
  const refereeInr = Math.min(cfg.refereeInr, cap)
  for (const [side, tenantId, inr, note] of [
    ['referrer', referrerTenant ?? '', referrerInr, 'Referral reward: a merchant you referred made their first payment'],
    ['referee', refereeTenant, refereeInr, 'Referral reward: welcome credit for joining through a referral'],
  ] as const) {
    if (!(inr > 0)) continue
    const r = await credit({ tenantId, amountInr: inr, category: 'goodwill_credit', externalRef: referralRef(referredOwnerId, side), note })
    if (!r.ok) return hold(pool, referredOwnerId, 'credit_failed')
  }
  await pool.query(
    `UPDATE owner_referrals SET status = 'rewarded', referrer_reward_inr = $2, referee_reward_inr = $3, rewarded_at = $4, note = NULL
      WHERE referred_owner_id = $1 AND status = 'pending'`,
    [referredOwnerId, referrerInr, refereeInr, now.toISOString()]
  )
  return 'rewarded'
}

/** A paid charge on a workspace: reward the pending referral of each of its owners. Zero-value charges don't count. */
export async function rewardReferralsForTenant(tenantId: string, valueInr: number, deps: RewardDeps = {}): Promise<number> {
  if (!(valueInr > 0)) return 0
  const pool = deps.pool ?? controlPlanePool()
  const r = await pool.query(
    `SELECT r.referred_owner_id FROM owner_tenants ot JOIN owner_referrals r ON r.referred_owner_id = ot.owner_id
      WHERE ot.tenant_id = $1 AND ot.role = 'owner' AND r.status = 'pending'`,
    [tenantId]
  )
  let rewarded = 0
  for (const row of r.rows) if ((await rewardReferral(row.referred_owner_id, { ...deps, pool, chargedTenantId: tenantId, chargeInr: valueInr })) === 'rewarded') rewarded++
  return rewarded
}

/** Retry the referrals this owner is waiting on as a referrer, for the referred owners who have paid. */
export async function rewardPendingForReferrer(referrerOwnerId: string, deps: RewardDeps = {}): Promise<number> {
  const pool = deps.pool ?? controlPlanePool()
  const r = await pool.query(
    `SELECT r.referred_owner_id, paid.tenant_id AS paid_tenant_id, paid.net_paise
       FROM owner_referrals r
       LEFT JOIN LATERAL (
         SELECT c.tenant_id, c.amount_paise - c.refunded_paise AS net_paise, c.currency, c.inr_rate FROM owner_tenants ot JOIN billing_charges c ON c.tenant_id = ot.tenant_id
          WHERE ot.owner_id = r.referred_owner_id AND ot.role = 'owner' AND c.amount_paise > c.refunded_paise
          ORDER BY c.charged_at LIMIT 1) paid ON true
      WHERE r.referrer_owner_id = $1 AND r.status = 'pending'`,
    [referrerOwnerId]
  )
  let rewarded = 0
  for (const row of r.rows) {
    if (!row.paid_tenant_id) continue
    // A charge abroad counts in rupees at the rate stored on it.
    const chargeInr = exportValue(Number(row.net_paise), row.currency ?? RUPEE, Number(row.inr_rate ?? 1)).inr
    if ((await rewardReferral(row.referred_owner_id, { ...deps, pool, chargedTenantId: row.paid_tenant_id, chargeInr })) === 'rewarded') rewarded++
  }
  return rewarded
}
