import 'server-only'
import { z } from 'zod'
import { queryMany, queryOne } from '@/lib/shared/db'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { getWhatsAppProvider } from '@/lib/shared/messaging'
import { normalizeWhatsAppPhone } from '@/lib/shared/whatsapp'
import { phone10 } from '@/lib/orders/by-phone'
import { mayContactBuyer, NO_BUYER_CONTACT } from '@/lib/marketplace/buyer-contact'
import { invoiceUrlForOrder, orderUrlById } from '@/lib/shared/customer-links'
import { agentReply, type AgentRef } from '@/lib/support/admin'
import { postMessage } from '@/lib/support/messages'
import { getSessionRow } from '@/lib/support/sessions'
import type { SupportMessage } from '@/lib/support/types'
import { findOrCreateWhatsAppChat, openWhatsAppChat, sendTemplateToChat } from '@/lib/support/inbox/chat'
import { inr, windowOf } from '@/lib/support/inbox/common'
import { findUserByPhone } from '@/lib/support/inbox/context'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import { addNote } from '@/lib/support/inbox/notes'
import { listInboxTemplates } from '@/lib/support/inbox/templates'
import { waChatHref } from './scope'
import { OPEN_TEMPLATE, type OrderChatInfo, type OrderChatState } from './order-chat-types'

// "Text on WhatsApp" on an order: a chat with the order's customer on the store's own linked number (the WhatsApp
// page), with the order attached. Free text only inside the 24 h window; outside it an approved template opens it.

const SETUP: Partial<Record<OrderChatState, string>> = { no_number: '/admin/whatsapp', off: '/admin/settings/site-controls' }
const MAX_ITEMS = 3

interface OrderRow {
  id: string
  order_number: string
  status: string
  total: number
  source: string | null
  user_id: string | null
  phone: string | null
  name: string | null
}

async function loadOrder(orderId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return null
  const o = await queryOne<OrderRow>(
    `SELECT o.id::text, o.order_number, o.status, o.total_amount::float AS total, o.source, o.user_id::text,
            COALESCE(NULLIF(o.customer_phone, ''), NULLIF(u.phone, '')) AS phone,
            COALESCE(NULLIF(o.customer_name, ''), NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), '')) AS name
       FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
    [orderId]
  )
  if (!o) return null
  const items = await queryMany<{ name: string; qty: number }>(`SELECT product_name AS name, quantity::float AS qty FROM order_items WHERE order_id = $1 ORDER BY created_at, id`, [orderId])
  return { o, items }
}

/** Where the customer sees the order: their account page, or the public invoice for a guest who has one. */
async function customerLink(o: OrderRow): Promise<string | null> {
  try {
    if (!o.user_id) {
      const invoice = await invoiceUrlForOrder(o.id)
      if (invoice) return invoice
    }
    return await orderUrlById(o.id)
  } catch {
    return null
  }
}

async function openTemplate(): Promise<OrderChatInfo['template']> {
  const { templates } = await listInboxTemplates('inbox')
  const t = templates.find(x => x.slug === OPEN_TEMPLATE)
  return t ? { slug: t.slug, approved: t.approved, body: t.body } : null
}

/** Everything the "Text on WhatsApp" panel shows before anything is sent. */
export async function orderChatInfo(orderId: string): Promise<OrderChatInfo> {
  const loaded = await loadOrder(orderId)
  if (!loaded) throw new InboxError('Order not found', 404)
  const { o, items } = loaded
  const base = {
    setupHref: null,
    order: { id: o.id, number: o.order_number, total: o.total, status: o.status, itemCount: items.length, items: items.slice(0, MAX_ITEMS), link: await customerLink(o) },
    customer: { name: o.name, phone: o.phone },
    chat: null,
    template: null,
  }
  const e164 = normalizeWhatsAppPhone(o.phone ?? '')
  const state: OrderChatState = !mayContactBuyer(o.source)
    ? 'marketplace'
    : !e164 || phone10(e164).length < 10
      ? 'no_phone'
      : !(await getFeatureFlags()).whatsappEnabled
        ? 'off'
        : !(await getWhatsAppProvider('inbox').catch(() => null))?.configured
          ? 'no_number'
          : 'ready'
  if (state !== 'ready') return { ...base, state, setupHref: SETUP[state] ?? null }
  const p10 = phone10(e164)
  const open = await openWhatsAppChat(p10, await findUserByPhone(p10), true)
  return {
    ...base,
    state,
    chat: open ? { id: open.id, href: waChatHref(open.id), windowOpen: windowOf(open).open, expiresAt: windowOf(open).expiresAt } : null,
    // messaging-service down: the panel's template picker says so itself.
    template: await openTemplate().catch(() => null),
  }
}

export const orderChatSchema = z
  .object({
    text: z.string().trim().max(4096).optional(),
    template: z.object({ slug: z.string().min(1).max(120), variables: z.record(z.string(), z.string().max(1000)).default({}) }).optional(),
  })
  .refine(b => !!b.template || !!b.text, { message: 'Write a message or pick a template' })

const REFUSED: Partial<Record<OrderChatState, () => InboxError>> = {
  marketplace: () => new InboxError(NO_BUYER_CONTACT, 409, 'marketplace'),
  no_phone: () => new InboxError('This order has no WhatsApp number', 422, 'no_phone'),
  off: () => new InboxError('WhatsApp is switched off for this store (Site Controls)', 409, 'channel_off'),
  no_number: () => new InboxError('Link your WhatsApp number in Conversations > WhatsApp first', 409, 'no_number'),
}

/** Open (or reuse) the customer's chat on the store's own number and send: the edited text when the 24 h window is
 *  open (409 window_closed if not), else the template. Either way the chat carries the order. */
export async function textOrderOnWhatsApp(
  agent: AgentRef,
  orderId: string,
  input: z.infer<typeof orderChatSchema>
): Promise<{ sessionId: string; href: string; message: SupportMessage; sent: 'text' | 'template' }> {
  const info = await orderChatInfo(orderId)
  const refused = REFUSED[info.state]
  if (refused) throw refused()
  const { session } = await findOrCreateWhatsAppChat({ phone: info.customer.phone ?? '', name: info.customer.name, via: 'inbox' })
  const out = { sessionId: session.id, href: waChatHref(session.id) }
  const text = input.text?.trim() ?? ''
  if (input.template) {
    const message = await sendTemplateToChat(session, agent, input.template)
    const fresh = (await getSessionRow(session.id)) ?? session
    await postMessage({ session: fresh, sender: 'system', text: `Order #${info.order.number} · ${inr(info.order.total)}`, lang: 'en', inbound: true, entityType: 'order', entityId: orderId })
    // The summary waits for the customer's reply; a note keeps it at hand in the chat.
    if (text) await addNote(session.id, agent, `#${info.order.number}: ${text}`)
    return { ...out, message, sent: 'template' }
  }
  if (!windowOf(session).open) throw windowClosed()
  const message = await agentReply(session, agent, { text, attachments: [], autoTranslate: false, entity: { type: 'order', id: orderId } })
  return { ...out, message, sent: 'text' }
}
