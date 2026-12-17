import { controlPlanePool } from '@/lib/tenant-registry'
import type { Pool } from './code'

// Read models for the owner's "Refer & earn" page and the controller's Referrals section. Personal data is masked
// here, before it leaves the server: a first name and an initial, or a masked email; never the full email or phone.

export function maskEmail(email: string | null | undefined): string {
  const [local, domain] = String(email ?? '').split('@')
  if (!local || !domain) return '***'
  const dot = domain.lastIndexOf('.')
  const host = dot > 0 ? `${domain[0]}***${domain.slice(dot)}` : `${domain[0]}***`
  return `${local[0]}***@${host}`
}

export function maskName(name: string | null | undefined, email?: string | null): string {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return maskEmail(email)
  const last = parts.length > 1 ? parts[parts.length - 1] : ''
  return last ? `${parts[0]} ${[...last][0]}.` : `${[...parts[0]][0]}***`
}

export interface OwnerReferralRow {
  label: string
  signedUpAt: string
  status: 'pending' | 'rewarded'
  rewardInr: number | null
}

export interface OwnerReferrals {
  rows: OwnerReferralRow[]
  rewarded: number
  earnedInr: number
}

export async function listOwnerReferrals(ownerId: string, pool: Pool = controlPlanePool()): Promise<OwnerReferrals> {
  const r = await pool.query(
    `SELECT r.status, r.created_at, r.referrer_reward_inr, o.name, o.email
       FROM owner_referrals r JOIN owners o ON o.id = r.referred_owner_id
      WHERE r.referrer_owner_id = $1 AND r.status <> 'void'
      ORDER BY r.created_at DESC LIMIT 200`,
    [ownerId]
  )
  const rows: OwnerReferralRow[] = r.rows.map(x => ({
    label: maskName(x.name, x.email),
    signedUpAt: new Date(x.created_at).toISOString(),
    status: x.status === 'rewarded' ? 'rewarded' : 'pending',
    rewardInr: x.status === 'rewarded' && x.referrer_reward_inr != null ? Number(x.referrer_reward_inr) : null,
  }))
  return { rows, rewarded: rows.filter(x => x.status === 'rewarded').length, earnedInr: rows.reduce((s, x) => s + (x.rewardInr ?? 0), 0) }
}

export interface AdminReferralRow {
  id: string
  referred: string
  referrer: string | null
  ref: string
  source: string
  status: string
  note: string | null
  referrerRewardInr: number | null
  refereeRewardInr: number | null
  createdAt: string
  rewardedAt: string | null
}

export interface PoweredByRow {
  source: string
  signups: number
  rewarded: number
}

export interface AdminReferralReport {
  totals: { referrals: number; pending: number; rewarded: number; void: number; referrerInr: number; refereeInr: number }
  rows: AdminReferralRow[]
  poweredBy: PoweredByRow[]
}

export async function adminReferralReport(pool: Pool = controlPlanePool()): Promise<AdminReferralReport> {
  const [list, totals, powered] = await Promise.all([
    pool.query(
      `SELECT r.referred_owner_id, r.ref, r.source, r.status, r.note, r.referrer_reward_inr, r.referee_reward_inr, r.created_at, r.rewarded_at,
              d.name AS referred_name, d.email AS referred_email, f.name AS referrer_name, f.email AS referrer_email
         FROM owner_referrals r JOIN owners d ON d.id = r.referred_owner_id LEFT JOIN owners f ON f.id = r.referrer_owner_id
        ORDER BY r.created_at DESC LIMIT 500`
    ),
    pool.query(
      `SELECT count(*) AS referrals,
              count(*) FILTER (WHERE status = 'pending') AS pending,
              count(*) FILTER (WHERE status = 'rewarded') AS rewarded,
              count(*) FILTER (WHERE status = 'void') AS void,
              COALESCE(sum(referrer_reward_inr) FILTER (WHERE status = 'rewarded'), 0) AS referrer_inr,
              COALESCE(sum(referee_reward_inr) FILTER (WHERE status = 'rewarded'), 0) AS referee_inr
         FROM owner_referrals`
    ),
    pool.query(
      `SELECT a.utm->>'utm_source' AS source, count(*) AS signups, count(*) FILTER (WHERE r.status = 'rewarded') AS rewarded
         FROM owner_attribution a LEFT JOIN owner_referrals r ON r.referred_owner_id = a.owner_id
        WHERE a.utm->>'utm_medium' = 'powered_by'
        GROUP BY 1 ORDER BY 2 DESC, 1`
    ),
  ])
  const t = totals.rows[0] ?? {}
  return {
    totals: {
      referrals: Number(t.referrals ?? 0),
      pending: Number(t.pending ?? 0),
      rewarded: Number(t.rewarded ?? 0),
      void: Number(t.void ?? 0),
      referrerInr: Number(t.referrer_inr ?? 0),
      refereeInr: Number(t.referee_inr ?? 0),
    },
    rows: list.rows.map(x => ({
      id: x.referred_owner_id,
      referred: maskName(x.referred_name, x.referred_email),
      referrer: x.referrer_email || x.referrer_name ? maskName(x.referrer_name, x.referrer_email) : null,
      ref: x.ref,
      source: x.source,
      status: x.status,
      note: x.note ?? null,
      referrerRewardInr: x.referrer_reward_inr == null ? null : Number(x.referrer_reward_inr),
      refereeRewardInr: x.referee_reward_inr == null ? null : Number(x.referee_reward_inr),
      createdAt: new Date(x.created_at).toISOString(),
      rewardedAt: x.rewarded_at ? new Date(x.rewarded_at).toISOString() : null,
    })),
    poweredBy: powered.rows.map(x => ({ source: x.source || '-', signups: Number(x.signups), rewarded: Number(x.rewarded) })),
  }
}
