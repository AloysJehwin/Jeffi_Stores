import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { emitSession, getSessionRow } from '../sessions'
import { getMessage, postMessage } from '../messages'
import { getInboxSettings } from '../inbox-settings'
import type { AiInsight, InboxSettings } from '../inbox-types'
import { claimInsight, toInsightDto, updateInsight } from './insights'

// Auto-reply: off by default. The AI answers only when staff set a timer on the chat (or the store default is on) and
// nobody answered in time: lib/whatsapp/timers.ts arms ai_reply_due_at, the per-minute sweep calls sendDueAutoReply.

export const STAFF_QUIET_MS = 15 * 60_000
export const MATCH_SCORE_MIN = 0.8

export interface AutoReplyContext {
  waProvider: string | null | undefined
  /** The customer's message carried an image, voice note, file or video. */
  hasMedia: boolean
  inHours: boolean
  /** When a staff member (or the phone app) last wrote in this chat. */
  lastStaffAt: Date | null
  now: Date
  /** The timer ran out: nobody answered, so the hours and quiet-period rules don't apply. */
  viaTimer?: boolean
  /** Timer path: the customer's message was only media, no words. */
  mediaOnly?: boolean
}

const inStock = (m: { stockStatus: string; stockQty: number | null }) => !/out/i.test(m.stockStatus ?? '') && (m.stockQty == null || m.stockQty > 0)

type Decidable = Pick<AiInsight, 'status' | 'intent' | 'confidence' | 'reply' | 'items'>

/** Timer path: why the AI must not answer (null = it may). The reply on a ready insight already passed the price guard. */
export function timerReason(insight: Decidable, settings: Pick<InboxSettings, 'threshold'>, ctx: Pick<AutoReplyContext, 'waProvider' | 'mediaOnly'>): string | null {
  if (ctx.waProvider !== 'meta') return 'this chat is not on the store\'s WhatsApp number'
  if (ctx.mediaOnly) return 'the message has no words, only media'
  if (insight.status !== 'ready' || !insight.reply?.trim()) return 'it could not write a reply it was sure of'
  if (insight.confidence == null || insight.confidence < settings.threshold) return 'it was not confident enough'
  if (insight.intent === 'complaint') return 'the customer seems unhappy'
  if (insight.intent === 'payment_proof') return 'it is about a payment'
  return null
}

/** Whether the AI may send this insight's reply without a person looking at it. */
export function decide(insight: Decidable, settings: Pick<InboxSettings, 'autoReply' | 'threshold'>, ctx: AutoReplyContext): boolean {
  if (ctx.viaTimer) return timerReason(insight, settings, ctx) === null
  if (!settings.autoReply) return false
  if (ctx.waProvider !== 'meta') return false
  if (!ctx.inHours) return false
  if (ctx.hasMedia) return false
  if (ctx.lastStaffAt && ctx.now.getTime() - ctx.lastStaffAt.getTime() < STAFF_QUIET_MS) return false
  if (insight.status !== 'ready' || !insight.reply?.trim()) return false
  if (insight.confidence == null || insight.confidence < settings.threshold) return false
  if (insight.intent === 'greeting') return true
  if (insight.intent === 'product_enquiry') {
    return insight.items.length > 0 && insight.items.every(it => {
      const best = it.matches[0]
      return !!best && best.score >= MATCH_SCORE_MIN && inStock(best)
    })
  }
  return false
}

/** The assigned admin (or every admin with the WhatsApp scope, one broadcast row) hears why the AI stayed quiet. */
async function notifyDeclined(sessionId: string, assignedAdminId: string | null, reason: string): Promise<void> {
  const [{ createAdminNotification }, { chatName }, { waChatHref }] = await Promise.all([import('@/lib/shared/admin-notify'), import('@/lib/whatsapp/reminders'), import('@/lib/whatsapp/scope')])
  await createAdminNotification({
    type: 'whatsapp_ai_declined',
    category: 'support',
    title: `The AI didn't answer ${await chatName(sessionId)}`,
    message: `${reason.charAt(0).toUpperCase()}${reason.slice(1)}${/[.!?]$/.test(reason) ? '' : '.'}`,
    link: waChatHref(sessionId),
    entityType: 'support_session',
    entityId: sessionId,
    scope: 'whatsapp:read',
    recipientAdminId: assignedAdminId,
  })
}

export interface DueReplyResult {
  sent: boolean
  reason?: string
}

/**
 * The chat's AI timer ran out: answer the customer's latest message with the AI's reply when it is safe to
 * (decide, timer path), else tell staff why not. Claims the due time first so two sweeps never answer twice.
 */
export async function sendDueAutoReply(sessionId: string): Promise<DueReplyResult> {
  const claimed = await queryOne<{ id: string }>(`UPDATE support_sessions SET ai_reply_due_at = NULL WHERE id = $1 AND ai_reply_due_at IS NOT NULL AND ai_reply_due_at <= now() RETURNING id`, [sessionId])
  if (!claimed) return { sent: false, reason: 'not due' }
  await emitSession(sessionId)
  const session = await getSessionRow(sessionId)
  if (!session || session.status !== 'open' || session.channel !== 'whatsapp' || session.wa_provider !== 'meta') return { sent: false, reason: 'chat closed' }

  const last = await queryOne<{ id: string; sender: string }>(`SELECT id::text AS id, sender FROM support_messages WHERE session_id = $1 AND sender <> 'system' ORDER BY created_at DESC, id DESC LIMIT 1`, [sessionId])
  if (!last || last.sender !== 'customer') return { sent: false, reason: 'answered' }

  const decline = async (reason: string): Promise<DueReplyResult> => {
    await notifyDeclined(sessionId, session.assigned_admin_id, reason).catch(err => console.error('[wa-ai] notify failed', err instanceof Error ? err.message : err))
    return { sent: false, reason }
  }

  const settings = await getInboxSettings()
  if (!settings.aiEnabled || session.ai_enabled === false) return decline('the AI is switched off here')

  const row = await queryOne(`SELECT * FROM support_ai_insights WHERE message_id = $1 AND kind = 'message'`, [last.id])
  let insight: AiInsight | null = row ? toInsightDto(row) : null
  if (insight && (insight.status === 'sent' || insight.status === 'auto')) return { sent: false, reason: 'answered' }
  if (!insight || insight.status === 'pending' || insight.status === 'failed') {
    const { analyzeMessage } = await import('./analyze')
    insight = await analyzeMessage(sessionId, last.id)
  }
  if (!insight) return { sent: false, reason: 'no message' }
  if (insight.status === 'failed' && insight.error) return decline(insight.error)

  const message = (await getMessage(last.id))?.message
  const reason = timerReason(insight, settings, {
    waProvider: session.wa_provider,
    mediaOnly: !!message && message.attachments.length > 0 && !message.text.trim(),
  })
  if (reason) return decline(reason)

  // Claim the insight so a staff click on "send" and this never both answer.
  if (!(await claimInsight(insight.id, ['ready'], 'auto'))) return { sent: false, reason: 'answered' }
  try {
    await postMessage({ session, sender: 'ai', origin: 'auto', text: insight.reply!, channel: 'whatsapp', lang: insight.lang })
    return { sent: true }
  } catch (err) {
    console.error('[wa-ai] auto-reply failed', err instanceof Error ? err.message : err)
    await updateInsight(insight.id, { status: 'ready', error: 'The automatic reply could not be sent.' })
    return decline('the reply could not be sent')
  }
}
