import { getRedisClient } from '@/lib/shared/redis'
import { publishScoped } from './events'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'

// When a member's tab last checked in, per realm. Online = a beat within ONLINE_MS.

export const ONLINE_MS = 90_000
const KEEP_SECONDS = 7 * 24 * 60 * 60
const key = (realm: string, memberId: string) => `${realm}:seen:${memberId}`

export const isOnline = (at: string | null | undefined, now = Date.now()) => !!at && now - new Date(at).getTime() < ONLINE_MS

export async function touchMember(adminId: string, opts: { leaving?: boolean; peers?: string[] } = {}, scope: TeamScope = ADMIN_TEAM_SCOPE): Promise<string> {
  const at = new Date(Date.now() - (opts.leaving ? ONLINE_MS + 1000 : 0)).toISOString()
  const realm = await scope.realm()
  try {
    await getRedisClient().set(key(realm, adminId), at, 'EX', KEEP_SECONDS)
  } catch {
    /* best effort */
  }
  if (opts.peers?.length) await publishScoped(scope, opts.peers, { type: 'presence', adminId, online: !opts.leaving, at }, realm)
  return at
}

export async function lastSeen(adminIds: string[], scope: TeamScope = ADMIN_TEAM_SCOPE): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const realm = await scope.realm()
  await Promise.all(
    adminIds.map(async id => {
      try {
        const at = await getRedisClient().get(key(realm, id))
        if (at) out.set(id, at)
      } catch {
        /* unknown */
      }
    })
  )
  return out
}
