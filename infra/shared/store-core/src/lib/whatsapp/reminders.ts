import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { emitSession, getSessionRow, updateSession, type SessionRow } from '@/lib/support/sessions'
import { waChatHref } from './scope'

// Per-chat reminders: the bell tells the chosen staff member (default: whoever has the chat) when one is due.

const BATCH = 50

export class ReminderError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
    this.name = 'ReminderError'
  }
}

export interface ReminderInput {
  /** When to remind; null clears the reminder. */
  at: string | null
  note?: string | null
  /** Who gets the notification; default the chat's assigned admin, else the one setting it. */
  adminId?: string | null
}

/** The chat's name as the staff know it: customer name, else the WhatsApp contact, else the number. */
export async function chatName(sessionId: string): Promise<string> {
  const r = await queryOne<{ name: string | null }>(
    `SELECT COALESCE(NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), NULLIF(s.contact_name, ''), NULLIF(s.contact_phone, '')) AS name
       FROM support_sessions s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = $1`,
    [sessionId]
  ).catch(() => null)
  return r?.name || 'a customer'
}

export async function setReminder(sessionId: string, input: ReminderInput, actor: { adminId: string }): Promise<SessionRow | null> {
  if (input.at == null) {
    return updateSession(sessionId, { remind_at: null, remind_note: null, remind_admin_id: null, reminded_at: null })
  }
  const at = new Date(input.at)
  if (Number.isNaN(at.getTime())) throw new ReminderError('That reminder time is not valid.')
  if (at.getTime() <= Date.now()) throw new ReminderError('The reminder time must be in the future.')
  const session = await getSessionRow(sessionId)
  if (!session) return null
  const note = (input.note ?? '').trim().slice(0, 300)
  return updateSession(sessionId, {
    remind_at: at.toISOString(),
    remind_note: note || null,
    remind_admin_id: input.adminId || session.assigned_admin_id || actor.adminId,
    reminded_at: null,
  })
}

/** Notify for every reminder that came due; returns how many. */
export async function sweepReminders(): Promise<number> {
  const due = await queryMany<{ id: string; remind_note: string | null; remind_admin_id: string | null; assigned_admin_id: string | null }>(
    `SELECT id::text AS id, remind_note, remind_admin_id::text AS remind_admin_id, assigned_admin_id::text AS assigned_admin_id
       FROM support_sessions WHERE remind_at <= now() AND reminded_at IS NULL ORDER BY remind_at LIMIT ${BATCH}`
  )
  let n = 0
  for (const d of due) {
    // Claim first so two sweeps never notify twice.
    const claimed = await queryOne<{ id: string }>(`UPDATE support_sessions SET reminded_at = now() WHERE id = $1 AND reminded_at IS NULL RETURNING id`, [d.id])
    if (!claimed) continue
    await emitSession(d.id)
    await createAdminNotification({
      type: 'whatsapp_reminder',
      category: 'support',
      title: `Reminder: ${await chatName(d.id)}`,
      message: d.remind_note,
      link: waChatHref(d.id),
      entityType: 'support_session',
      entityId: d.id,
      scope: 'whatsapp:read',
      recipientAdminId: d.remind_admin_id ?? d.assigned_admin_id,
    })
    n++
  }
  return n
}
