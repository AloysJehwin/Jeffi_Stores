import 'server-only'
import type { z } from 'zod'
import { queryMany, queryOne } from '@/lib/shared/db'
import { mayContactBuyer, NO_BUYER_CONTACT } from '@/lib/marketplace/buyer-contact'
import { invoiceUrlForOrder, orderUrlById } from '@/lib/shared/customer-links'
import type { AgentRef } from '@/lib/support/admin'
import { inr } from '@/lib/support/inbox/common'
import { InboxError } from '@/lib/support/inbox/errors'
import { phoneChat, phoneChatSchema, REFUSED, sendToPhone, type SentToPhone } from './phone-chat'
import type { OrderChatInfo } from './order-chat-types'

// "Text on WhatsApp" on an order: a chat with the order's customer on the store's own linked number (the WhatsApp
// page), with the order attached (phone-chat.ts).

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

/** Everything the "Text on WhatsApp" panel shows before anything is sent. */
export async function orderChatInfo(orderId: string): Promise<OrderChatInfo> {
  const loaded = await loadOrder(orderId)
  if (!loaded) throw new InboxError('Order not found', 404)
  const { o, items } = loaded
  const chat = mayContactBuyer(o.source) ? await phoneChat(o.phone) : { state: 'marketplace' as const, setupHref: null, chat: null, template: null }
  return {
    ...chat,
    order: { id: o.id, number: o.order_number, total: o.total, status: o.status, itemCount: items.length, items: items.slice(0, MAX_ITEMS), link: await customerLink(o) },
    customer: { name: o.name, phone: o.phone },
  }
}

export const orderChatSchema = phoneChatSchema

/** Sends to the order's customer; either way the chat carries the order. */
export async function textOrderOnWhatsApp(agent: AgentRef, orderId: string, input: z.infer<typeof orderChatSchema>): Promise<SentToPhone> {
  const info = await orderChatInfo(orderId)
  if (info.state === 'marketplace') throw new InboxError(NO_BUYER_CONTACT, 409, 'marketplace')
  if (info.state === 'no_phone') throw new InboxError('This order has no WhatsApp number', 422, 'no_phone')
  const refused = REFUSED[info.state]
  if (refused) throw refused()
  return sendToPhone(agent, info.customer, input, {
    about: `Order #${info.order.number} · ${inr(info.order.total)}`,
    note: `#${info.order.number}`,
    entity: { type: 'order', id: orderId },
  })
}
