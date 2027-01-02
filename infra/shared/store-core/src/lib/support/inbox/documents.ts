import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { docServiceFetch } from '@/lib/documents/proxy'
import { generateOrderInvoice } from '@/lib/documents/invoice'
import { documentUrl } from '@/lib/shared/customer-links'
import { InboxError } from './errors'
import { mayContactBuyer, NO_BUYER_CONTACT } from '@/lib/marketplace/buyer-contact'
import { storeFileName } from '@/lib/documents/file-name'

export type DocKind = 'invoice' | 'quotation' | 'order'

export interface AdminClaims {
  adminId: string
  role: string
  scopes?: string[] | null
}

/** A document the chat can send, with the facts its message and templates need. */
export interface ChatDocument {
  doc: DocKind
  /** What the message is about, as D's follow-ups read it. */
  entityType: 'quotation' | 'order'
  entityId: string
  number: string
  amount: number
  /** The quotation's or order's own currency. */
  currency?: string | null
  /** The customer-facing page on the store's document host. */
  viewUrl: string | null
  customerName: string | null
  phone: string | null
  filename: string
  bytes: Buffer
  label: string
  /** Quotation only: for the reply context. */
  quotation?: { email: string | null }
}

/** Phone, name and number of a record without rendering its PDF (the send-document route needs the phone first). */
export async function documentContact(doc: DocKind, id: string): Promise<{ phone: string | null; name: string | null } | null> {
  if (doc === 'quotation') {
    const q = await queryOne<{ phone: string | null; name: string | null }>(
      `SELECT COALESCE(NULLIF(consignee_phone, ''), NULLIF(buyer_phone, '')) AS phone, COALESCE(NULLIF(consignee_name, ''), buyer_name) AS name FROM quotations WHERE id = $1`,
      [id]
    ).catch(() => null)
    return q ?? null
  }
  const o = await queryOne<{ phone: string | null; name: string | null }>(
    `SELECT COALESCE(NULLIF(o.customer_phone, ''), NULLIF(u.phone, '')) AS phone,
            COALESCE(NULLIF(o.customer_name, ''), NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), '')) AS name
       FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
    [id]
  ).catch(() => null)
  return o ?? null
}

export async function loadDocument(doc: DocKind, id: string, admin: AdminClaims): Promise<ChatDocument> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new InboxError('Document not found', 404)
  if (doc === 'quotation') {
    const q = await queryOne<any>(`SELECT * FROM quotations WHERE id = $1`, [id])
    if (!q) throw new InboxError('Quotation not found', 404)
    if (q.status === 'draft') throw new InboxError('Finalise the quotation before sending it', 409)
    const res = await docServiceFetch(`/admin/quotations/${id}/pdf`, { adminId: admin.adminId, role: admin.role, scopes: admin.scopes ?? [] }).catch(() => null)
    if (!res?.ok) throw new InboxError('The quotation PDF could not be made right now', 502)
    const bytes = Buffer.from(await res.arrayBuffer())
    return {
      doc,
      entityType: 'quotation',
      entityId: id,
      number: q.quote_number,
      amount: Number(q.total_amount ?? 0),
      currency: q.currency ?? null,
      viewUrl: q.view_token ? await documentUrl('quotation', q.view_token).catch(() => null) : null,
      customerName: q.consignee_name || q.buyer_name || null,
      phone: q.consignee_phone || q.buyer_phone || null,
      filename: await storeFileName('quotation', { number: q.quote_number, party: q.buyer_name || q.consignee_name }),
      bytes,
      label: 'quotation',
      quotation: { email: q.consignee_email || q.buyer_email || null },
    }
  }
  // invoice and order: the order's tax invoice (a receipt-only order has none yet)
  const o = await queryOne<any>(
    `SELECT o.id::text, o.order_number, o.invoice_number, o.total_amount::float AS total, o.currency, o.view_token::text, o.customer_name, o.source,
            COALESCE(NULLIF(o.customer_phone, ''), NULLIF(u.phone, '')) AS phone,
            COALESCE(NULLIF(o.customer_name, ''), NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), '')) AS name
       FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
    [id]
  )
  if (!o) throw new InboxError('Order not found', 404)
  if (!mayContactBuyer(o.source)) throw new InboxError(NO_BUYER_CONTACT, 409)
  if (!o.invoice_number) throw new InboxError('This order has no invoice yet, so there is nothing to send', 422)
  const pdf = await generateOrderInvoice(id).catch(() => null)
  if (!pdf) throw new InboxError('The invoice PDF is not ready yet', 502)
  return {
    doc,
    entityType: 'order',
    entityId: id,
    number: o.invoice_number,
    amount: o.total,
    currency: o.currency ?? null,
    viewUrl: o.view_token ? await documentUrl('invoice', o.view_token).catch(() => null) : null,
    customerName: o.name,
    phone: o.phone,
    filename: await storeFileName('invoice', { number: o.invoice_number, party: o.name }),
    bytes: pdf,
    label: 'invoice',
  }
}
