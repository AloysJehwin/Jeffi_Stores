import { NEW_OWNER_WINDOW_MS } from '@controller/lib/attribution/persist'
import type { Attribution } from '@controller/lib/attribution/capture'
import { recordReferral } from './resolve'
import { controlPlanePool } from '@/lib/tenant-registry'
import { rewardPendingForReferrer } from './reward'

// Referral work at an owner's sign-in: a new owner who came through a ?ref= link is recorded once, and rewards
// that were waiting on this owner as a referrer (no active store yet, or the monthly cap) are retried, and a partner
// row with this owner's email is linked to them. Never throws.

export async function onOwnerSignIn(owner: { id: string; created_at?: Date | string | null }, a: Attribution | null, now: Date = new Date()): Promise<void> {
  try {
    const createdAt = owner.created_at ? new Date(owner.created_at).getTime() : now.getTime()
    if (a?.ref && now.getTime() - createdAt <= NEW_OWNER_WINDOW_MS) await recordReferral(owner.id, a.ref)
  } catch (e: any) {
    console.warn(`[referrals] sign-up not recorded: ${e?.message || e}`)
  }
  try {
    // A partner approved before they had an account is linked to it at the first sign-in with that email.
    await controlPlanePool().query(`UPDATE partners p SET owner_id = o.id FROM owners o WHERE o.id = $1 AND p.owner_id IS NULL AND p.email = lower(o.email)`, [owner.id])
  } catch (e: any) {
    console.warn(`[referrals] partner not linked: ${e?.message || e}`)
  }
  try {
    await rewardPendingForReferrer(owner.id)
  } catch (e: any) {
    console.warn(`[referrals] pending rewards not retried: ${e?.message || e}`)
  }
}
