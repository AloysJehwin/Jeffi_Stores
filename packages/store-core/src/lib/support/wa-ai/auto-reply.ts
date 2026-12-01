import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { getSessionRow, type SessionRow } from '../sessions'
import { postMessage } from '../messages'
import { getInboxSettings, withinHours } from '../inbox-settings'
import type { AiInsight, InboxSettings } from '../inbox-types'
import type { SupportMessage } from '../types'
import { claimInsight, updateInsight } from './insights'

// Auto-reply: off by default. Only simple, well-grounded answers on the store's own Meta number, in business hours,
// when no person has written in the chat lately.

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
}

const inStock = (m: { stockStatus: string; stockQty: number | null }) => !/out/i.test(m.stockStatus ?? '') && (m.stockQty == null || m.stockQty > 0)

/** Whether the AI may send this insight's reply without a person looking at it. */
export function decide(insight: Pick<AiInsight, 'status' | 'intent' | 'confidence' | 'reply' | 'items'>, settings: Pick<InboxSettings, 'autoReply' | 'threshold'>, ctx: AutoReplyContext): boolean {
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

/** Send the insight's reply as the AI when decide() allows it. Returns whether it was sent. */
export async function maybeAutoReply(session: SessionRow, message: SupportMessage, insight: AiInsight): Promise<boolean> {
  const settings = await getInboxSettings()
  if (!settings.autoReply) return false
  const last = await queryOne<{ at: string | null }>(`SELECT max(created_at) AS at FROM support_messages WHERE session_id = $1 AND sender = 'admin'`, [session.id])
  const ctx: AutoReplyContext = {
    waProvider: session.wa_provider,
    hasMedia: message.attachments.length > 0,
    inHours: withinHours(settings.hours),
    lastStaffAt: last?.at ? new Date(last.at) : null,
    now: new Date(),
  }
  if (!decide(insight, settings, ctx)) return false
  // Claim first so two runs never answer the same message.
  const claimed = await claimInsight(insight.id, ['ready'], 'auto')
  if (!claimed) return false
  const fresh = (await getSessionRow(session.id)) ?? session
  if (fresh.status !== 'open') {
    await claimInsight(insight.id, ['auto'], 'ready')
    return false
  }
  try {
    await postMessage({ session: fresh, sender: 'ai', origin: 'auto', text: insight.reply!, channel: 'whatsapp', lang: insight.lang })
    return true
  } catch (err) {
    console.error('[wa-ai] auto-reply failed', err instanceof Error ? err.message : err)
    await updateInsight(insight.id, { status: 'ready', error: 'The automatic reply could not be sent.' })
    return false
  }
}
