import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import type { MessagingChannel } from '@/lib/messaging/tenant-senders'

// Switches and priority for the platform's SMS and WhatsApp accounts (provider_registry kinds 'sms' and
// 'whatsapp'). No rows (table missing, control plane down) = today's behaviour.

export interface MessagingRow {
  slug: string
  enabled: boolean
  priority: number
}

const TTL_MS = 30_000
let cache: { at: number; rows: Record<MessagingChannel, MessagingRow[]> } | null = null

export function invalidateMessagingRegistry(): void {
  cache = null
}

export async function messagingRows(channel: MessagingChannel): Promise<MessagingRow[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.rows[channel] ?? []
  try {
    const r = await controlPlanePool().query<{ kind: MessagingChannel; slug: string; enabled: boolean; priority: number }>(
      `SELECT kind, slug, enabled, priority FROM provider_registry WHERE kind IN ('sms', 'whatsapp') ORDER BY priority, slug`
    )
    const rows: Record<MessagingChannel, MessagingRow[]> = { sms: [], whatsapp: [] }
    for (const x of r.rows) rows[x.kind]?.push({ slug: x.slug, enabled: x.enabled !== false, priority: Number(x.priority) || 0 })
    cache = { at: Date.now(), rows }
    return rows[channel]
  } catch {
    return cache?.rows[channel] ?? []
  }
}
