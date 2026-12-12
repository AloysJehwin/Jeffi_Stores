import { getRedisClient } from '@/lib/shared/redis'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { publishTeamEvent } from './events'

// When a member's tab last checked in, per store. Online = a beat within ONLINE_MS.

export const ONLINE_MS = 90_000
const KEEP_SECONDS = 7 * 24 * 60 * 60
const key = (tid: string | null, adminId: string) => `team:${tid || 'platform'}:seen:${adminId}`

export const isOnline = (at: string | null | undefined, now = Date.now()) => !!at && now - new Date(at).getTime() < ONLINE_MS

export async function touchMember(adminId: string, opts: { leaving?: boolean; peers?: string[] } = {}): Promise<string> {
  const at = new Date(Date.now() - (opts.leaving ? ONLINE_MS + 1000 : 0)).toISOString()
  const tid = await resolveTenantId().catch(() => null)
  try {
    await getRedisClient().set(key(tid, adminId), at, 'EX', KEEP_SECONDS)
  } catch {
    /* best effort */
  }
  if (opts.peers?.length) await publishTeamEvent(opts.peers, { type: 'presence', adminId, online: !opts.leaving, at }, tid)
  return at
}

export async function lastSeen(adminIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const tid = await resolveTenantId().catch(() => null)
  await Promise.all(
    adminIds.map(async id => {
      try {
        const at = await getRedisClient().get(key(tid, id))
        if (at) out.set(id, at)
      } catch {
        /* unknown */
      }
    })
  )
  return out
}
