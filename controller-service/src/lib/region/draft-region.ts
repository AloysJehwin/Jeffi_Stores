import 'server-only'
import type { StoreRegion } from '@/lib/region'
import { getDraft } from '@/lib/tenant-registry'
import { getStudioSessionById } from '@controller/lib/site-studio/sessions'
import { signupRegion } from './tenant-region'

/** The region an owner signs up with, from their draft; India's until they pick a country. */
export async function ownerDraftRegion(ownerId: string): Promise<StoreRegion> {
  return signupRegion((await getDraft(ownerId).catch(() => null))?.data?.region)
}

/** The region of the store a studio session designs; null for no session. */
export async function studioSessionRegion(sessionId: string): Promise<StoreRegion | null> {
  const session = await getStudioSessionById(sessionId).catch(() => null)
  return session ? ownerDraftRegion(session.owner_id) : null
}
