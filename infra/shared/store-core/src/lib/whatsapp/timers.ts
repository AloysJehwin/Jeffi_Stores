import 'server-only'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { emitSession, updateSession, type SessionRow } from '@/lib/support/sessions'
import { getInboxSettings, withinHours } from '@/lib/support/inbox-settings'
import type { SupportSender } from '@/lib/support/types'
import { sweepReminders } from './reminders'

// AI answer timers (infra/docs/WHATSAPP_INBOX.md): the AI never answers on its own unless staff set a timer on a chat
// ("answer if nobody does within N minutes", optionally until a time) or the store turned the default timer on.
// A customer message arms ai_reply_due_at; any staff or AI message cancels it; the per-minute cron sends what is due.

const MAX_MINUTES = 1440
const BATCH = 20

export interface AiTimerInput {
  /** null cancels the timer (minutes, until and the pending answer). */
  minutes: number | null
  /** The timer lapses at this time; null/omitted = keeps running until cancelled. */
  until?: string | null
}

export class TimerError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
    this.name = 'TimerError'
  }
}

/** Clear a pending AI answer; true when there was one. Tells the open inbox. */
export async function clearReplyDue(sessionId: string): Promise<boolean> {
  const r = await queryOne<{ id: string }>(`UPDATE support_sessions SET ai_reply_due_at = NULL WHERE id = $1 AND ai_reply_due_at IS NOT NULL RETURNING id`, [sessionId])
  if (r) await emitSession(sessionId)
  return !!r
}

/** Arm the pending AI answer for a customer's new message when the chat's timer (or the store default) says so. */
export async function scheduleReplyDue(session: Pick<SessionRow, 'id'>): Promise<number | null> {
  const settings = await getInboxSettings()
  if (!settings.aiEnabled) return null
  const s = await queryOne<{ ai_enabled: boolean | null; ai_timer_minutes: number | null; ai_timer_until: string | null }>(
    `SELECT ai_enabled, ai_timer_minutes, ai_timer_until FROM support_sessions WHERE id = $1`,
    [session.id]
  )
  if (!s || s.ai_enabled === false) return null
  const chatTimer = Number(s.ai_timer_minutes) > 0 && (!s.ai_timer_until || new Date(s.ai_timer_until).getTime() > Date.now())
  let minutes: number | null = null
  if (chatTimer) minutes = Number(s.ai_timer_minutes)
  else if (settings.autoReply && withinHours(settings.hours)) minutes = settings.autoReplyAfterMinutes
  if (!minutes) return null
  await updateSession(session.id, { ai_reply_due_at: new Date(Date.now() + minutes * 60_000).toISOString() })
  return minutes
}

/** postMessage hook (WhatsApp chats on the store's Meta number): customer message arms, staff/AI message cancels. */
export async function onWaMessagePosted(session: Pick<SessionRow, 'id'>, sender: SupportSender): Promise<void> {
  if (sender === 'customer') await scheduleReplyDue(session)
  else if (sender === 'admin' || sender === 'ai') await clearReplyDue(session.id)
}

/** Set (or, with minutes null, cancel) the chat's AI timer. A customer message still waiting for an answer is timed from when it arrived. */
export async function setAiTimer(sessionId: string, input: AiTimerInput): Promise<SessionRow | null> {
  if (input.minutes == null) {
    return updateSession(sessionId, { ai_timer_minutes: null, ai_timer_until: null, ai_reply_due_at: null })
  }
  const minutes = Math.round(Number(input.minutes))
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > MAX_MINUTES) throw new TimerError(`Choose between 1 and ${MAX_MINUTES} minutes.`)
  let until: string | null = null
  if (input.until) {
    const t = new Date(input.until)
    if (Number.isNaN(t.getTime())) throw new TimerError('That end time is not valid.')
    if (t.getTime() <= Date.now()) throw new TimerError('The end time must be in the future.')
    until = t.toISOString()
  }
  const last = await queryOne<{ sender: string; at: string }>(
    `SELECT sender, created_at AS at FROM support_messages WHERE session_id = $1 AND sender <> 'system' ORDER BY created_at DESC, id DESC LIMIT 1`,
    [sessionId]
  )
  let due: string | null = null
  if (last?.sender === 'customer') {
    const at = Math.max(new Date(last.at).getTime() + minutes * 60_000, Date.now())
    if (!until || at < new Date(until).getTime()) due = new Date(at).toISOString()
  }
  return updateSession(sessionId, { ai_timer_minutes: minutes, ai_timer_until: until, ai_reply_due_at: due })
}

/** Timers whose end time passed stop; chats that closed lose their pending answer. */
async function expireTimers(): Promise<void> {
  const expired = await queryMany<{ id: string }>(
    `UPDATE support_sessions SET ai_timer_minutes = NULL, ai_timer_until = NULL WHERE ai_timer_until IS NOT NULL AND ai_timer_until <= now() RETURNING id::text AS id`
  )
  for (const r of expired) await emitSession(r.id)
  await query(`UPDATE support_sessions SET ai_reply_due_at = NULL WHERE ai_reply_due_at IS NOT NULL AND ai_reply_due_at <= now() AND status <> 'open'`)
}

/** The per-minute sweep: AI answers that came due, expired timers, reminders that came due. */
export async function sweepWaTimers(): Promise<{ replies: number; reminders: number }> {
  await expireTimers()
  const due = await queryMany<{ id: string }>(
    `SELECT id::text AS id FROM support_sessions
      WHERE ai_reply_due_at <= now() AND status = 'open' AND channel = 'whatsapp' AND wa_provider = 'meta'
      ORDER BY ai_reply_due_at LIMIT ${BATCH}`
  )
  let replies = 0
  if (due.length) {
    const { sendDueAutoReply } = await import('@/lib/support/wa-ai/auto-reply')
    for (const d of due) {
      try {
        if ((await sendDueAutoReply(d.id)).sent) replies++
      } catch (err) {
        console.error('[wa-timers] auto-reply failed', d.id, err instanceof Error ? err.message : err)
      }
    }
  }
  const reminders = await sweepReminders()
  return { replies, reminders }
}
