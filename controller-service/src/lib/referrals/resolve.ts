import { controlPlanePool } from '@/lib/tenant-registry'
import type { Pool } from './code'

// Who a ?ref= value names. An owner code maps to that owner, a tenant slug to the tenant's owner, a Showcase slug
// to the site's owner. "flagship" (jeffistores.in's own link) and anything unknown name nobody; both are recorded
// with source 'flagship'. An owner never refers themselves.

export type ReferralSource = 'code' | 'store' | 'showcase' | 'flagship'

export interface ResolvedReferrer {
  referrerOwnerId: string | null
  source: ReferralSource
}

export async function resolveReferrer(ref: string, referredOwnerId: string, pool: Pool = controlPlanePool()): Promise<ResolvedReferrer> {
  const key = ref.toLowerCase()
  if (key === 'flagship') return { referrerOwnerId: null, source: 'flagship' }
  const r = await pool.query(
    `SELECT src, owner_id FROM (
       SELECT 1 AS p, 'code' AS src, owner_id FROM owner_referral_codes WHERE code = $1
       UNION ALL
       SELECT 2, 'store', ot.owner_id FROM tenants t JOIN owner_tenants ot ON ot.tenant_id = t.id WHERE t.slug = $1 AND ot.role = 'owner'
       UNION ALL
       SELECT 3, 'showcase', owner_id FROM showcase_sites WHERE slug = $1
     ) x ORDER BY p LIMIT 1`,
    [key]
  )
  const hit = r.rows[0]
  if (!hit || hit.owner_id === referredOwnerId) return { referrerOwnerId: null, source: hit ? (hit.src as ReferralSource) : 'flagship' }
  return { referrerOwnerId: hit.owner_id, source: hit.src as ReferralSource }
}

/** Save the referral of a new owner once; true when this call added the row. A row without a referrer is void. */
export async function recordReferral(referredOwnerId: string, ref: string, pool: Pool = controlPlanePool()): Promise<boolean> {
  const { referrerOwnerId, source } = await resolveReferrer(ref, referredOwnerId, pool)
  const r = await pool.query(
    `INSERT INTO owner_referrals (referred_owner_id, referrer_owner_id, ref, source, status, note)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (referred_owner_id) DO NOTHING`,
    [referredOwnerId, referrerOwnerId, ref, source, referrerOwnerId ? 'pending' : 'void', referrerOwnerId ? null : 'no_referrer']
  )
  return (r.rowCount ?? 0) > 0
}
