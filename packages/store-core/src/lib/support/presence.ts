import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { getRedisClient } from '@/lib/shared/redis'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { publishSupportEvent } from './events'
import { PRESENCE_TTL_MS, type SupportSession } from './types'

// When a signed-in customer was last on the support page, per store: they count as online in all
// their web, app and email chats, not only the one on screen. WhatsApp gives no presence.

const KEEP_SECONDS = 7 * 24 * 60 * 60
const key = (tenantId: string | null, userId: string) => `support:${tenantId || 'platform'}:visitor:${userId}`

/** A beat from the support page; `leaving` marks the tab going away. Tells open inboxes. */
export async function touchVisitor(userId: string, opts: { leaving?: boolean; skip?: string } = {}): Promise<string> {
  const at = new Date(Date.now() - (opts.leaving ? PRESENCE_TTL_MS + 1000 : 0)).toISOString()
  const tid = await resolveTenantId().catch(() => null)
  try {
    await getRedisClient().set(key(tid, userId), at, 'EX', KEEP_SECONDS)
  } catch {
    /* best effort */
  }
  const chats = await queryMany<{ id: string }>(
    `SELECT id FROM support_sessions
      WHERE user_id = $1 AND channel IS DISTINCT FROM 'whatsapp' AND id IS DISTINCT FROM $2::uuid
      ORDER BY (status = 'open') DESC, COALESCE(last_message_at, created_at) DESC LIMIT 10`,
    [userId, opts.skip ?? null]
  )
  await Promise.all(
    (chats ?? []).map(c => publishSupportEvent({ kind: 'presence', sessionId: c.id, side: 'customer', lastSeenAt: at, active: !opts.leaving }, tid))
  )
  return at
}

/** Raises each chat's customerLastSeenAt to the customer's latest visit. */
export async function withVisitorPresence(sessions: SupportSession[]): Promise<SupportSession[]> {
  const userOf = (s: SupportSession) => (s.channel === 'whatsapp' ? null : s.customer.id)
  const ids = [...new Set(sessions.map(userOf).filter((id): id is string => !!id))]
  if (!ids.length) return sessions
  const tid = await resolveTenantId().catch(() => null)
  const seen = new Map<string, string>()
  await Promise.all(
    ids.map(async id => {
      try {
        const at = await getRedisClient().get(key(tid, id))
        if (at) seen.set(id, at)
      } catch {
        /* the chat's own value stands */
      }
    })
  )
  return sessions.map(s => {
    const id = userOf(s)
    const at = id ? seen.get(id) : undefined
    return at && (!s.customerLastSeenAt || at > s.customerLastSeenAt) ? { ...s, customerLastSeenAt: at } : s
  })
}
