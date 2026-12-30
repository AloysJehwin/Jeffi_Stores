import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { docServiceFetch } from '@/lib/documents/proxy'
import { phone10 } from '@/lib/orders/by-phone'
import type { SupportMessage } from '../types'
import { postMessage } from '../messages'
import type { SessionRow } from '../sessions'
import { findOrCreateWhatsAppChat } from './chat'
import { chatPhone } from './common'
import { findUserByPhone } from './context'
import { documentContact, type AdminClaims, type DocKind } from './documents'
import { isMetaWaChat, waChatHref } from '@/lib/whatsapp/scope'
import { chaseQuotePayment } from '@/lib/whatsapp/quote-followups'
import { InboxError } from './errors'
import { sendDocumentToChat, type SendCtx } from './send'

/** Send an order / invoice / quotation PDF to its customer's WhatsApp chat (opening one when there is none). */
export async function sendDocumentToRecord(ctx: Omit<SendCtx, 'session'>, input: { doc: DocKind; id: string }): Promise<{ sessionId: string; message: SupportMessage; href: string }> {
  const contact = await documentContact(input.doc, input.id)
  if (!contact) throw new InboxError(`${input.doc === 'quotation' ? 'Quotation' : input.doc === 'invoice' ? 'Invoice' : 'Order'} not found`, 404)
  if (!contact.phone) throw new InboxError(`This ${input.doc} has no phone number`, 422)
  const { session } = await findOrCreateWhatsAppChat({ phone: contact.phone, name: contact.name })
  const message = await sendDocumentToChat({ ...ctx, session }, input)
  return { sessionId: session.id, message, href: isMetaWaChat(session) ? waChatHref(session.id) : `/admin/support?s=${session.id}` }
}

/** The quotation must be this chat's customer's: its phone matches the chat's, or an RFQ of the matched account made it. */
async function ownQuotation(s: SessionRow, id: string): Promise<{ id: string; quote_number: string; status: string; customer_response: string | null; converted_order_id: string | null } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const p10 = phone10(await chatPhone(s))
  const userId = s.user_id ?? (await findUserByPhone(p10))
  return queryOne(
    `SELECT q.id::text, q.quote_number, q.status, q.customer_response, q.converted_order_id::text
       FROM quotations q
      WHERE q.id = $1
        AND (($2 <> '' AND (right(regexp_replace(COALESCE(q.consignee_phone, ''), '\\D', '', 'g'), 10) = $2 OR right(regexp_replace(COALESCE(q.buyer_phone, ''), '\\D', '', 'g'), 10) = $2))
          OR ($3::uuid IS NOT NULL AND EXISTS (SELECT 1 FROM business_rfqs b WHERE b.converted_quotation_id = q.id AND b.user_id = $3::uuid)))`,
    [id, p10.length >= 10 ? p10 : '', userId]
  )
}

/** Quotation to an (unpaid) order through document-service, as the admin; says so in the thread. */
export async function convertChatQuotation(s: SessionRow, admin: AdminClaims, quotationId: string): Promise<{ orderId: string; orderNumber: string; invoiceNumber: string | null }> {
  const q = await ownQuotation(s, quotationId)
  if (!q) throw new InboxError('Quotation not found for this customer', 404)
  if (q.converted_order_id) throw new InboxError('This quotation is already converted to an order', 409)
  if (q.customer_response === 'rejected') throw new InboxError('The customer declined this quotation', 409)
  if (q.status !== 'final') throw new InboxError('Only a finalised quotation can be converted to an order', 409)
  const res = await docServiceFetch(`/admin/quotations/${q.id}/convert-to-invoice`, { adminId: admin.adminId, role: admin.role, scopes: admin.scopes ?? [] }, { method: 'POST', body: { paymentMode: 'credit', enableDelivery: false } }).catch(() => null)
  const data: any = await res?.json().catch(() => ({}))
  if (!res) throw new InboxError('The conversion service is not reachable right now', 503)
  if (!res.ok || !data?.orderId) throw new InboxError(data?.error || 'The quotation could not be converted', res.ok ? 502 : res.status === 404 ? 404 : res.status >= 500 ? 502 : 409)
  await postMessage({
    session: s,
    sender: 'system',
    text: `Quotation ${q.quote_number} converted to order #${data.orderNumber}${data.savedAsDraft ? ' (saved as a draft: some items are short of stock)' : ''}`,
    lang: 'en',
    inbound: true,
    entityType: 'order',
    entityId: data.orderId,
  })
  if (isMetaWaChat(s)) void chaseQuotePayment(s, { orderId: data.orderId, orderNumber: data.orderNumber, quotationId: q.id })
  return { orderId: data.orderId, orderNumber: data.orderNumber, invoiceNumber: data.invoiceNumber ?? null }
}
