import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { completeAutoTask } from '@/lib/shared/auto-tasks'
import type { AgentRef } from '@/lib/support/admin'
import { getSessionRow, type SessionRow } from '@/lib/support/sessions'
import { inr, windowOf } from '@/lib/support/inbox/common'
import { sendDocumentToChat } from '@/lib/support/inbox/send'
import { sendReceiptToChat } from './documents'
import { waChatHref } from './scope'

// A paid order that is linked to a WhatsApp chat (a payment link, UPI QR or PDF was sent there, or it was sold from the
// chat) puts its invoice and a payment receipt into that chat and rings the bell. Fire-and-forget from the payment
// paths: it never throws, and it sends once per order (the receipt message is the marker).

const inflight = new Set<string>()
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** The meta WhatsApp chat an order belongs to: it was sent there, or its QR-first intent was made there. */
async function chatOf(orderId: string): Promise<SessionRow | null> {
  const r = await queryOne<{ id: string }>(
    `SELECT s.id::text AS id FROM support_sessions s
      WHERE s.channel = 'whatsapp' AND s.wa_provider = 'meta'
        AND (EXISTS (SELECT 1 FROM support_messages m WHERE m.session_id = s.id AND m.entity_type = 'order' AND m.entity_id = $1::uuid)
             OR s.id::text = (SELECT payload->>'waChatId' FROM payment_intents WHERE result_ref = $1::uuid LIMIT 1))
      ORDER BY s.last_message_at DESC NULLS LAST LIMIT 1`,
    [orderId]
  )
  return r ? getSessionRow(r.id) : null
}

/** Who sends on the chat's behalf: its assigned staff member, else whoever wrote last. */
async function agentFor(s: SessionRow): Promise<AgentRef | null> {
  const id =
    s.assigned_admin_id ??
    (await queryOne<{ id: string }>(`SELECT admin_id::text AS id FROM support_messages WHERE session_id = $1 AND sender = 'admin' AND admin_id IS NOT NULL ORDER BY created_at DESC LIMIT 1`, [s.id]))?.id
  if (!id) return null
  const r = await queryOne<{ name: string | null; support_language: string | null }>(
    `SELECT NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), '') AS name, a.support_language FROM admins a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = $1`,
    [id]
  ).catch(() => null)
  return { adminId: id, name: r?.name || 'Support', lang: r?.support_language || 'en' }
}

/** The invoice (when the order has one) and a receipt into the chat. Each goes on its own; a failed one is reported, not thrown. */
export async function sendOrderPaidDocuments(ctx: { session: SessionRow; agent: AgentRef }, orderId: string): Promise<{ invoice: boolean; receipt: boolean }> {
  const out = { invoice: false, receipt: false }
  const claims = { adminId: ctx.agent.adminId, role: 'admin', scopes: [] as string[] }
  const hasInvoice = async () => !!(await queryOne(`SELECT 1 FROM orders WHERE id = $1 AND invoice_number IS NOT NULL`, [orderId]).catch(() => null))
  // The invoice number is issued by the post-payment steps, which may still be running.
  if (!(await hasInvoice())) await sleep(4000)
  if (await hasInvoice()) {
    try {
      await sendDocumentToChat({ session: ctx.session, admin: claims, agent: ctx.agent }, { doc: 'invoice', id: orderId })
      out.invoice = true
    } catch (e) {
      console.error('[whatsapp] paid invoice', orderId, (e as Error)?.message)
    }
  }
  if (windowOf(ctx.session).open) {
    try {
      await sendReceiptToChat(ctx, orderId)
      out.receipt = true
    } catch (e) {
      console.error('[whatsapp] paid receipt', orderId, (e as Error)?.message)
    }
  }
  return out
}

async function run(orderId: string) {
  const session = await chatOf(orderId)
  if (!session) return
  const sent = await queryOne(`SELECT 1 FROM support_messages WHERE session_id = $1 AND entity_type = 'receipt' AND entity_id = $2::uuid LIMIT 1`, [session.id, orderId])
  if (sent) return
  const order = await queryOne<{ order_number: string; total: number }>(`SELECT order_number, total_amount::float AS total FROM orders WHERE id = $1`, [orderId])
  if (!order) return
  const agent = await agentFor(session)
  const docs = agent ? await sendOrderPaidDocuments({ session, agent }, orderId) : { invoice: false, receipt: false }
  const what = docs.invoice && docs.receipt ? 'Invoice and receipt sent.' : docs.invoice ? 'Invoice sent; no receipt (24-hour window closed).' : docs.receipt ? 'Receipt sent.' : 'Nothing could be sent automatically: send the documents from the chat.'
  await createAdminNotification({
    type: 'wa_payment_received',
    category: 'orders',
    title: 'Payment received in chat',
    message: `Order #${order.order_number} · ${inr(order.total)}. ${what}`,
    link: waChatHref(session.id),
    entityType: 'order',
    entityId: orderId,
    scope: 'whatsapp:read',
    recipientAdminId: session.assigned_admin_id ?? null,
  })
}

/** Call once an order has just become paid. Safe to call from any payment path, any number of times. */
export async function afterOrderPaid(orderId: string): Promise<void> {
  if (inflight.has(orderId)) return
  inflight.add(orderId)
  try {
    await completeAutoTask('chase_quote_payment', orderId).catch(() => {})
    await run(orderId)
  } catch (e) {
    console.error('[whatsapp] paid', orderId, (e as Error)?.message)
  } finally {
    inflight.delete(orderId)
  }
}
