import 'server-only'
import type { z } from 'zod'
import { queryMany, queryOne } from '@/lib/shared/db'
import { mayContactBuyer, NO_BUYER_CONTACT } from '@/lib/marketplace/buyer-contact'
import { documentUrl, invoiceUrlForOrder, orderUrlById } from '@/lib/shared/customer-links'
import type { AgentRef } from '@/lib/support/admin'
import { amountText } from '@/lib/replies/money'
import { inr } from '@/lib/support/inbox/common'
import { InboxError } from '@/lib/support/inbox/errors'
import { phoneChat, type phoneChatSchema, REFUSED, sendToPhone, type SentToPhone } from './phone-chat'
import { TEXT_TEMPLATES, type RecordChatInfo, type TextKind } from './types'

// "Text on WhatsApp" on an order, invoice, quotation, purchase order, quote request, customer or supplier: a Support
// chat with that person on the admin's own number, about that record (phone-chat.ts).

const MAX_ITEMS = 3

const TITLE: Record<TextKind, string> = { order: 'Order', invoice: 'Invoice', quotation: 'Quotation', purchase_order: 'Purchase order', rfq: 'Quote request', customer: 'Customer', supplier: 'Supplier' }

interface Row {
  name: string | null
  phone: string | null
  number?: string | null
  total?: number | null
  currency?: string | null
  source?: string | null
  status?: string | null
  view_token?: string | null
  user_id?: string | null
  invoice_number?: string | null
}

const PERSON = `COALESCE(NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), bp.company_name) AS name, NULLIF(u.phone, '') AS phone`

const ROW: Record<TextKind, string> = {
  order: `SELECT o.order_number AS number, o.invoice_number, o.total_amount::float AS total, o.source, o.status, o.user_id::text,
                 COALESCE(NULLIF(o.customer_phone, ''), NULLIF(u.phone, '')) AS phone,
                 COALESCE(NULLIF(o.customer_name, ''), NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), '')) AS name
            FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
  get invoice() {
    return this.order
  },
  quotation: `SELECT quote_number AS number, total_amount::float AS total, status, view_token::text,
                     COALESCE(NULLIF(consignee_phone, ''), NULLIF(buyer_phone, '')) AS phone, COALESCE(NULLIF(consignee_name, ''), buyer_name) AS name
                FROM quotations WHERE id = $1`,
  purchase_order: `SELECT p.po_number AS number, p.total_amount::float AS total, p.status, p.view_token::text, NULLIF(s.phone, '') AS phone, COALESCE(NULLIF(s.contact_name, ''), s.name) AS name
                     FROM purchase_orders p LEFT JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = $1`,
  rfq: `SELECT r.rfq_number AS number, ${PERSON} FROM business_rfqs r JOIN users u ON u.id = r.user_id LEFT JOIN business_profiles bp ON bp.user_id = u.id WHERE r.id = $1`,
  customer: `SELECT ${PERSON} FROM users u LEFT JOIN business_profiles bp ON bp.user_id = u.id WHERE u.id = $1`,
  supplier: `SELECT COALESCE(NULLIF(contact_name, ''), name) AS name, NULLIF(phone, '') AS phone FROM suppliers WHERE id = $1`,
}

/** Where they see the record: their account page, or the document's own page (none for a draft). */
async function linkOf(kind: TextKind, id: string, r: Row): Promise<string | null> {
  try {
    if (kind === 'quotation' || kind === 'purchase_order') return r.view_token && r.status !== 'draft' ? await documentUrl(kind === 'quotation' ? 'quotation' : 'purchaseorder', r.view_token) : null
    if (kind !== 'order' && kind !== 'invoice') return null
    if (kind === 'invoice' || !r.user_id) {
      const invoice = await invoiceUrlForOrder(id)
      if (invoice) return invoice
    }
    return await orderUrlById(id)
  } catch {
    return null
  }
}

/** Everything the "Text on WhatsApp" panel shows before anything is sent. */
export async function recordChatInfo(kind: TextKind, id: string): Promise<RecordChatInfo> {
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await queryOne<Row>(ROW[kind], [id]) : null
  if (!r) throw new InboxError(`${TITLE[kind]} not found`, 404)
  const templates = TEXT_TEMPLATES[kind]
  const chat = mayContactBuyer(r.source) ? await phoneChat(r.phone, templates) : { state: 'marketplace' as const, setupHref: null, chat: null, templates, template: null }
  const items = kind === 'order' ? await queryMany<{ name: string; qty: number }>(`SELECT product_name AS name, quantity::float AS qty FROM order_items WHERE order_id = $1 ORDER BY created_at, id`, [id]) : []
  return {
    ...chat,
    kind,
    record: {
      number: (kind === 'invoice' ? r.invoice_number : null) ?? r.number ?? null,
      total: r.total ?? null,
      itemCount: items.length,
      items: items.slice(0, MAX_ITEMS),
      link: await linkOf(kind, id, r),
    },
    customer: { name: r.name, phone: r.phone },
  }
}

/** Sends to the record's person; either way the chat says what it is about. */
export async function textRecord(agent: AgentRef, kind: TextKind, id: string, input: z.infer<typeof phoneChatSchema>): Promise<SentToPhone> {
  const info = await recordChatInfo(kind, id)
  if (info.state === 'marketplace') throw new InboxError(NO_BUYER_CONTACT, 409, 'marketplace')
  if (info.state === 'no_phone') throw new InboxError(`This ${TITLE[kind].toLowerCase()} has no WhatsApp number`, 422, 'no_phone')
  const refused = REFUSED[info.state]
  if (refused) throw refused()
  const { number, total } = info.record
  const money = total == null ? null : (await amountText(inr))(total)
  return sendToPhone(agent, info.customer, input, {
    about: [number ? `${TITLE[kind]} ${kind === 'order' ? '#' : ''}${number}` : TITLE[kind], money].filter(Boolean).join(' · '),
    note: number ? `${kind === 'order' ? '#' : ''}${number}` : TITLE[kind],
    templates: info.templates,
    ...(kind === 'order' || kind === 'invoice' ? { entity: { type: 'order' as const, id } } : kind === 'quotation' ? { entity: { type: 'quotation' as const, id } } : {}),
  })
}
