import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { phone10 } from '@/lib/orders/by-phone'
import type { SessionRow } from '../sessions'
import type { SupportMessage } from '../types'
import { afterResponse } from '../agent'
import { getInboxSettings } from '../inbox-settings'
import { decideAction, leadingYesNo, pendingActionForReply, yesNo } from '../agent/actions'
import { analyzeMessage } from './analyze'
import { upsertMessageInsight } from './insights'
import { thankYouReply } from './reply'

// The WhatsApp inbox AI (infra/docs/WHATSAPP_INBOX.md): for each customer message it reads voice notes and images,
// classifies the intent, extracts items/specs/qty, matches the catalog and suggests a reply. It answers on its own
// only when a timer on the chat ran out (auto-reply.ts sendDueAutoReply). Every model call goes through the AI gateway, billed to the store.
// The support assistant (runSupportTurn) never runs for these chats: people answer, the AI suggests.

export interface InboxHints {
  /** The WhatsApp message id the customer swiped to reply to. */
  repliedToSid?: string | null
  phone?: string | null
  provider: 'twilio' | 'aws' | 'meta'
}

/** A quotation the customer accepted a moment ago, in this chat's customer. */
async function justAcceptedQuotation(session: SessionRow, phone: string | null): Promise<{ id: string; number: string } | null> {
  const p10 = phone10(phone ?? session.contact_phone)
  return queryOne<{ id: string; number: string }>(
    `SELECT q.id::text, q.quote_number AS number FROM quotations q
      WHERE q.customer_response = 'accepted' AND q.converted_order_id IS NULL AND q.customer_response_at > now() - interval '5 minutes'
        AND (EXISTS (SELECT 1 FROM support_messages sm WHERE sm.session_id = $1 AND sm.entity_type = 'quotation' AND sm.entity_id = q.id)
             OR ($2 <> '' AND right(regexp_replace(COALESCE(q.consignee_phone, ''), '\\D', '', 'g'), 10) = $2))
      ORDER BY q.customer_response_at DESC LIMIT 1`,
    [session.id, p10.length === 10 ? p10 : '']
  ).catch(() => null)
}

async function acceptedCard(session: SessionRow, m: SupportMessage, hints: InboxHints): Promise<void> {
  const q = await justAcceptedQuotation(session, hints.phone ?? null)
  if (!q) return
  const reply = await thankYouReply({ brand: await currentBrandNameAsync(), lang: m.lang ?? session.customer_lang, quoteNumber: q.number, customerName: session.contact_name }).catch(() => null)
  await upsertMessageInsight(session.id, m.id, { intent: 'other', confidence: 1, lang: m.lang ?? session.customer_lang, reply, entity: { type: 'quotation', id: q.id }, status: 'ready' })
}

/** The store's AI switch and this chat's (read fresh: staff flip it while messages arrive). */
async function aiOn(sessionId: string): Promise<boolean> {
  if (!(await getInboxSettings()).aiEnabled) return false
  const r = await queryOne<{ ai_enabled: boolean | null }>(`SELECT ai_enabled FROM support_sessions WHERE id = $1`, [sessionId]).catch(() => null)
  return r?.ai_enabled !== false
}

/** A customer's WhatsApp message was stored (webhook, in the store's tenant context). Runs after the response. */
export async function onInboxMessage(session: SessionRow, message: SupportMessage, hints: InboxHints): Promise<void> {
  await afterResponse(async () => {
    if (hints.provider === 'meta') {
      const [{ alertStaffOfWaMessage }, { sendAutoMessages }] = await Promise.all([import('@/lib/whatsapp/alerts'), import('@/lib/whatsapp/auto-messages')])
      void alertStaffOfWaMessage(session, message).catch(err => console.error('[wa-ai] alert failed', err instanceof Error ? err.message : err))
      void sendAutoMessages(session, message).catch(err => console.error('[wa-ai] greeting/away failed', err instanceof Error ? err.message : err))
    }
    try {
      // (a) a bare yes/no answers the pending confirm card
      const decision = !message.attachments.length ? (yesNo(message.text) ?? leadingYesNo(message.text)) : null
      if (decision) {
        const pending = await pendingActionForReply(session.id)
        if (pending) {
          await decideAction(pending.id, session.id, decision, message.id)
          return
        }
      }
      // (b) an answer to a question the store asked (quotation, order change...)
      const { handleCustomerReply } = await import('@/lib/replies/engine')
      const handled = await handleCustomerReply({
        session,
        message,
        userId: session.user_id,
        phone: hints.phone ?? session.contact_phone,
        email: null,
        repliedToSid: hints.repliedToSid ?? null,
        token: null,
        verified: true,
      }).catch(err => {
        console.error('[wa-ai] replies failed', err instanceof Error ? err.message : err)
        return 'unhandled' as const
      })
      if (handled === 'handled') {
        await acceptedCard(session, message, hints)
        return
      }
      // (c) read it so staff see the suggestion; the AI never answers here: only a chat timer (or the store default)
      // arms an answer, and lib/whatsapp/timers.ts sends it when nobody replied in time
      if (!(await aiOn(session.id))) return
      await analyzeMessage(session.id, message.id)
    } catch (err) {
      console.error('[wa-ai] inbox message failed', err instanceof Error ? err.message : err)
    }
  })
}

export { analyzeMessage } from './analyze'
export { summarizeSession } from './summary'
export { draftQuotation } from './quote-draft'
export { sweepQuotationFollowUps } from './followups'
