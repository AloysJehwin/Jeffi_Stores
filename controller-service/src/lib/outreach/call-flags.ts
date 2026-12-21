import { outreachPool } from './db'
import { recordEvent } from './events'
import type { Flags } from './flags'

/**
 * Keeps an answered call's flags on the call and, as the latest of each, on its contact. Safe to run twice; a failure is only
 * logged, so the workflow step goes on. It touches nothing else: never the status, opt-out, DND, consent or suppression.
 */
export async function saveCallFlags(callId: string, flags: Flags, actor: string | null = null): Promise<void> {
  if (!Object.keys(flags).length) return
  try {
    // One statement, so a call and its contact never disagree; an older call read late does not replace a newer flag.
    const r = await outreachPool().query(
      `WITH c AS (
         UPDATE outreach_calls SET flags = $2::jsonb
          WHERE id = $1 AND answered_at IS NOT NULL AND flags IS DISTINCT FROM $2::jsonb
         RETURNING id, contact_id, to_char(COALESCE(ended_at, now()) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
       ), latest AS (
         SELECT c.contact_id, jsonb_object_agg(f.key, jsonb_build_object('value', f.value, 'at', c.at, 'callId', c.id)) AS flags
           FROM c JOIN outreach_contacts t ON t.id = c.contact_id CROSS JOIN jsonb_each_text($2::jsonb) f
          WHERE COALESCE(t.flags->f.key->>'at', '') <= c.at
          GROUP BY c.contact_id
       ), kept AS (
         UPDATE outreach_contacts t SET flags = t.flags || latest.flags, updated_at = now() FROM latest WHERE t.id = latest.contact_id
       )
       SELECT contact_id FROM c`,
      [callId, JSON.stringify(flags)]
    )
    const contactId = r.rows[0]?.contact_id
    if (contactId) await recordEvent(contactId, 'call_flagged', { callId, actor, data: flags })
    // The call's Team WhatsApp timeline entry carries the flags too.
    if (contactId) await import('@controller/lib/team-whatsapp/timeline').then(m => m.recordCallEntry(callId)).catch(() => {})
  } catch (e) {
    console.warn(`[outreach] flags of call ${callId} not saved:`, (e as Error)?.message)
  }
}
