import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'

// Delivery callbacks for Team WhatsApp sends: one indexed UPDATE by provider id, forward only (a late "delivered"
// never overwrites "read"); failed always lands.

const TO_STATUS: Record<string, 'sent' | 'delivered' | 'read' | 'failed'> = {
  accepted: 'sent',
  queued: 'sent',
  sending: 'sent',
  sent: 'sent',
  delivered: 'delivered',
  read: 'read',
  failed: 'failed',
  undelivered: 'failed',
}

const RANK = (col: string) => `CASE ${col} WHEN 'read' THEN 4 WHEN 'delivered' THEN 3 WHEN 'sent' THEN 2 WHEN 'queued' THEN 1 ELSE 0 END`

export async function applyTeamWaStatus(providerSid: string, rawStatus: string, error?: string | null): Promise<void> {
  const status = TO_STATUS[rawStatus.toLowerCase()]
  if (!status || !providerSid) return
  await controlPlanePool()
    .query(
      `UPDATE team_wa_messages
          SET status = $2, error = CASE WHEN $2 = 'failed' THEN $3 ELSE error END
        WHERE provider_message_id = $1 AND direction = 'out'
          AND ($2 = 'failed' OR ${RANK('$2')} > ${RANK('status')})`,
      [providerSid, status, status === 'failed' ? (error || 'Not delivered').slice(0, 300) : null]
    )
    .catch(() => {})
}
