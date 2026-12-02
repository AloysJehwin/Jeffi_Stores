import 'server-only'
import { completeAutoTask, createAutoTask } from '@/lib/shared/auto-tasks'
import { phone10 } from '@/lib/orders/by-phone'
import { chatPhone } from '@/lib/support/inbox/common'
import { findUserByPhone } from '@/lib/support/inbox/context'
import type { SessionRow } from '@/lib/support/sessions'
import { waChatHref } from './scope'

// Auto-tasks for a quotation sent from a chat. A task needs the customer's account (customer_tasks.user_id); a chat
// with no matched account gets none. createAutoTask de-duplicates per source (one open task per quotation / order).

type ChatRef = Pick<SessionRow, 'id' | 'user_id' | 'contact_phone'>

const customerOf = async (s: ChatRef) => s.user_id ?? (await findUserByPhone(phone10(await chatPhone(s))))

/** Two days after a quotation went out: ask the customer. Closed again when the quotation is converted. */
export async function followUpQuote(s: ChatRef, q: { quotationId: string; number: string }): Promise<string | null> {
  try {
    const userId = await customerOf(s)
    if (!userId) return null
    return await createAutoTask({
      userId,
      sourceKind: 'followup_quote',
      sourceRefId: q.quotationId,
      title: `Follow up on quotation ${q.number}`,
      description: `Sent on WhatsApp, no answer yet. Chat: ${waChatHref(s.id)}`,
      priority: 'medium',
      dueInDays: 2,
    })
  } catch (err) {
    console.error('[whatsapp] quote follow-up task', err)
    return null
  }
}

/** The quotation became an unpaid order: chase the payment, and the quote follow-up is no longer needed. */
export async function chaseQuotePayment(s: ChatRef, o: { orderId: string; orderNumber: string; quotationId?: string }): Promise<string | null> {
  try {
    if (o.quotationId) await completeAutoTask('followup_quote', o.quotationId)
    const userId = await customerOf(s)
    if (!userId) return null
    return await createAutoTask({
      userId,
      sourceKind: 'chase_quote_payment',
      sourceRefId: o.orderId,
      title: `Chase payment for order #${o.orderNumber}`,
      description: `Converted from a quotation, still unpaid. Chat: ${waChatHref(s.id)}`,
      priority: 'high',
      dueInDays: 2,
    })
  } catch (err) {
    console.error('[whatsapp] quote payment task', err)
    return null
  }
}
