import 'server-only'
import { getTranslator } from '@jeffi/i18n/load'
import { controlPlanePool } from '@/lib/tenant-registry'
import { recordEvent } from '@controller/lib/outreach/events'
import { getConversationRow, insertMessage } from './store'

// Take over / hand back. While a lead is taken over every workflow step that reaches them holds (reason taken_over), a
// hand-off node's included, and the AI's sends are refused. Handing back clears a hand-off (the AI resumes) and wakes
// the held runs at once, so they go on from the step that waited.

const pool = () => controlPlanePool()
type Row = Record<string, any>

export interface Member {
  id: string
  name: string
}

/** True: `by` takes the lead over (and is assigned when nobody is). False: handed back to the workflow. Null when the chat is gone. */
export async function setTakeover(id: string, on: boolean, by: Member): Promise<Row | null> {
  const r = on
    ? await pool().query(
        `UPDATE team_wa_conversations SET taken_over_at = now(), taken_over_by = $2::uuid,
                assignee_role = CASE WHEN assignee_id IS NULL THEN COALESCE((SELECT role FROM controller_users WHERE id = $2::uuid), assignee_role) ELSE assignee_role END,
                assignee_id = COALESCE(assignee_id, $2::uuid), updated_at = now()
          WHERE id = $1 RETURNING id, contact_id, phone`,
        [id, by.id]
      )
    : await pool().query(
        `UPDATE team_wa_conversations SET taken_over_at = NULL, taken_over_by = NULL, updated_at = now() WHERE id = $1 RETURNING id, contact_id, phone`,
        [id]
      )
  const c = r.rows[0]
  if (!c) return null
  const t = await getTranslator('en', 'controller.api')
  await insertMessage({
    conversationId: id,
    direction: 'out',
    kind: 'system',
    body: on ? t('teamWaSystemTakeover', { name: by.name }) : t('teamWaSystemHandback', { name: by.name }),
    authorId: by.id,
    authorName: by.name,
  })
  await recordEvent(c.contact_id ?? null, on ? 'team_takeover' : 'team_handback', {
    actor: `controller:${by.id}`,
    data: { conversation_id: id, by: by.id },
  }).catch(e => console.error('[team-whatsapp] takeover event not recorded', (e as Error)?.message))
  if (!on) {
    if (c.contact_id) {
      const { resume } = await import('@controller/lib/outreach/agent/runs')
      await resume(c.contact_id, `controller:${by.id}`, new Date()).catch(e => console.error('[team-whatsapp] hand-off not cleared', (e as Error)?.message))
    }
    await wakeHeldRuns(c.phone)
  }
  return getConversationRow(id)
}

/**
 * The runs (and parallel branches) of this phone's contacts that hold on taken_over: their retry time becomes now, so
 * the next cron tick runs the held step again. Other waits keep their time. The number of runs woken.
 */
export async function wakeHeldRuns(phone: string): Promise<number> {
  try {
    const subjects = `SELECT id::text FROM outreach_contacts WHERE phone = $1`
    await pool().query(
      `UPDATE workflow_run_branches b SET wake_at = now()
         FROM workflow_runs r
        WHERE b.run_id = r.id AND r.subject_type = 'contact' AND r.subject_id IN (${subjects}) AND r.status IN ('running', 'waiting')
          AND b.status = 'waiting' AND b.wait IS NULL AND b.wake_at > now() AND r.context->'nodes'->b.node_id->>'blocked' = 'taken_over'`,
      [phone]
    )
    const r = await pool().query(
      `UPDATE workflow_runs r SET wake_at = now()
        WHERE r.subject_type = 'contact' AND r.subject_id IN (${subjects}) AND r.status IN ('running', 'waiting') AND r.wake_at > now()
          AND ((r.wait IS NULL AND r.context->'nodes'->r.current_node_id->>'blocked' = 'taken_over')
               OR EXISTS (SELECT 1 FROM workflow_run_branches b WHERE b.run_id = r.id AND b.status = 'waiting' AND b.wait IS NULL
                            AND r.context->'nodes'->b.node_id->>'blocked' = 'taken_over'))
        RETURNING r.id`,
      [phone]
    )
    return r.rowCount ?? r.rows.length
  } catch (e) {
    console.error('[team-whatsapp] held runs not woken', (e as Error)?.message)
    return 0
  }
}
