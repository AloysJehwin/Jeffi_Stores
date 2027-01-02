import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { hasScope } from '@/lib/auth/scopes'
import type { AdminJWTPayload } from '@/lib/auth/jwt'
import { productLabel } from '@/lib/catalog/product-label'
import { docServiceFetch } from '@/lib/documents/proxy'
import { buildOrderDocuments } from '@/lib/documents/order-documents'
import { generateReceiptPDF, type ReceiptBusinessSettings, type ReceiptItem, type ReceiptOrder } from '@/lib/documents/receipt-pdf'
import { chargesGst } from '@/lib/documents/doc-region'
import { moneyText } from '@/lib/orders/store-money'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { DriveError } from '@/lib/drive/files'
import { nameTranslations, withLocalName } from '@/lib/documents/item-names'
import { recipientLocale } from '@/lib/messaging/recipient-locale'
import { phone10 } from '@/lib/orders/by-phone'
import { joinChat, type AgentRef } from '@/lib/support/admin'
import { postMessage } from '@/lib/support/messages'
import { getSessionRow, type SessionRow } from '@/lib/support/sessions'
import { chatPhone, inr, windowOf } from '@/lib/support/inbox/common'
import { buildOpsContext } from '@/lib/support/inbox/context'
import { loadDocument } from '@/lib/support/inbox/documents'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import { attachmentOf, storeChatFile } from '@/lib/support/inbox/files'
import { mayContactBuyer, NO_BUYER_CONTACT } from '@/lib/marketplace/buyer-contact'
import { storeFileName } from '@/lib/documents/file-name'

// More documents from the chat: receipt, packing slip, e-invoice, e-way bill, and (a supplier's chat) purchase orders.
// Each PDF is rendered by the existing libs, kept in the chat's private Drive folder and posted as a message.

export const CHAT_DOC_KINDS = ['receipt', 'packing_slip', 'einvoice', 'ewaybill', 'purchase_order'] as const
export type ChatDocKind = (typeof CHAT_DOC_KINDS)[number]

/** The record's own scope on top of whatsapp:write. */
export const CHAT_DOC_SCOPE: Record<ChatDocKind, string> = {
  receipt: 'orders:read',
  packing_slip: 'packing_slips:read',
  einvoice: 'invoices:read',
  ewaybill: 'orders:read',
  purchase_order: 'inventory:read',
}

export interface ChatDocItem {
  id: string
  label: string
  sub: string | null
}
export type ChatDocList = Record<ChatDocKind, ChatDocItem[]> & { supplier: string | null }

type Claims = { adminId: string; role: string; scopes?: string[] | null }

const dateIst = (v: unknown) => (v ? new Date(v as string).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : null)
const num = (v: unknown) => parseFloat(String(v ?? '0')) || 0

async function suppliersOf(session: SessionRow): Promise<Array<{ id: string; name: string }>> {
  const p10 = phone10(await chatPhone(session))
  if (p10.length < 10) return []
  return queryMany<{ id: string; name: string }>(
    `SELECT id::text, name FROM suppliers WHERE is_active IS NOT FALSE AND right(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $1 LIMIT 5`,
    [p10]
  ).catch(() => [])
}

/** What this chat can be sent, limited to the scopes the admin holds. */
export async function listChatDocuments(session: SessionRow, admin: Claims): Promise<ChatDocList> {
  const out: ChatDocList = { receipt: [], packing_slip: [], einvoice: [], ewaybill: [], purchase_order: [], supplier: null }
  const can = (k: ChatDocKind) => hasScope(admin.role, admin.scopes ?? [], CHAT_DOC_SCOPE[k])
  const orders = (await buildOpsContext(session).catch(() => null))?.orders ?? []
  if (orders.length) {
    const extra = await queryMany<{ id: string; irn_status: string | null; eway_bill_no: string | null }>(
      `SELECT id::text, irn_status, eway_bill_no FROM orders WHERE id = ANY($1::uuid[])`,
      [orders.map(o => o.id)]
    ).catch(() => [])
    const by = new Map(extra.map(e => [e.id, e]))
    for (const o of orders) {
      const sub = `${inr(o.total)} · ${o.status}`
      const x = by.get(o.id)
      if (can('receipt') && o.paymentStatus === 'paid') out.receipt.push({ id: o.id, label: `Receipt #${o.number}`, sub })
      if (can('packing_slip')) out.packing_slip.push({ id: o.id, label: `Packing slip #${o.number}`, sub })
      if (can('einvoice') && o.invoiceNumber && x?.irn_status === 'generated') out.einvoice.push({ id: o.id, label: `E-invoice ${o.invoiceNumber}`, sub })
      if (can('ewaybill') && x?.eway_bill_no) out.ewaybill.push({ id: o.id, label: `E-way bill ${x.eway_bill_no}`, sub: `Order #${o.number}` })
    }
  }
  if (can('purchase_order')) {
    const sup = await suppliersOf(session)
    if (sup.length) {
      out.supplier = sup[0].name
      const pos = await queryMany<{ id: string; po_number: string; status: string; total: string; order_date: string }>(
        `SELECT id::text, po_number, status, total_amount::text AS total, order_date FROM purchase_orders
          WHERE supplier_id = ANY($1::uuid[]) AND status <> 'draft' ORDER BY created_at DESC LIMIT 10`,
        [sup.map(s => s.id)]
      ).catch(() => [])
      out.purchase_order = pos.map(p => ({ id: p.id, label: `Purchase order ${p.po_number}`, sub: `${inr(p.total)} · ${p.status}` }))
    }
  }
  return out
}

/** A payment receipt for a paid order, rendered with the same PDF code as the cash-sale receipt, in the order's currency. */
export async function buildReceiptPdf(orderId: string): Promise<{ bytes: Buffer; filename: string; number: string; amount: number; currency: string }> {
  const o = await queryOne<any>(
    `SELECT o.id::text, o.user_id::text, o.customer_phone, o.order_number, o.invoice_number, o.invoice_date, o.created_at, o.payment_mode, o.payment_status, o.customer_name, o.notes,
            o.taxable_amount, o.cgst_amount, o.sgst_amount, o.igst_amount, o.is_igst, o.total_amount, o.source, o.currency,
            (SELECT COALESCE(p.gateway_method, p.payment_method) FROM payments p WHERE p.order_id = o.id AND p.status = 'completed' ORDER BY p.created_at DESC LIMIT 1) AS paid_by
       FROM orders o WHERE o.id = $1`,
    [orderId]
  )
  if (!o) throw new InboxError('Order not found', 404)
  if (!mayContactBuyer(o.source)) throw new InboxError(NO_BUYER_CONTACT, 409)
  if (o.payment_status !== 'paid') throw new InboxError('A receipt needs a paid order', 409)
  const [items, rows, region] = await Promise.all([
    queryMany<any>(`SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at, id`, [orderId]),
    queryMany<{ key: string; value: string }>(`SELECT key, value FROM site_settings WHERE key LIKE 'business_%'`),
    getStoreRegion(),
  ])
  const s: Record<string, string> = {}
  for (const r of rows) s[r.key] = r.value || ''
  const business: ReceiptBusinessSettings = { gstin: s.business_gstin || '', legalName: s.business_legal_name || '', tradeName: s.business_trade_name || '', address: s.business_address || '', phone: s.business_phone || '', region }
  const currency: string = o.currency || region.currency
  // A line saved without a rate reads 18% only under Indian GST.
  const defaultRate = chargesGst(region) ? 18 : 0
  const number = o.invoice_number || o.order_number
  const locale = await recipientLocale({ userId: o.user_id, phone: o.customer_phone })
  const names = await nameTranslations(items.map((it: any) => it.product_name), locale)
  const order: ReceiptOrder = {
    locale,
    invoice_number: number,
    invoice_date: o.invoice_date || o.created_at,
    payment_mode: o.paid_by || o.payment_mode || 'online',
    customer_name: o.customer_name || 'Customer',
    notes: o.notes || '',
    taxable_amount: num(o.taxable_amount),
    cgst_amount: num(o.cgst_amount),
    sgst_amount: num(o.sgst_amount),
    igst_amount: num(o.igst_amount),
    is_igst: !!o.is_igst,
    total_amount: num(o.total_amount),
    currency,
  }
  const lines: ReceiptItem[] = items.map((it: any) => ({
    product_name: withLocalName(productLabel(it, ' — '), it.product_name, names),
    quantity: num(it.quantity),
    unit_price: num(it.unit_price),
    discount_amount: num(it.discount_amount) || undefined,
    total_price: num(it.total_price),
    taxable_amount: num(it.taxable_amount),
    cgst_amount: num(it.cgst_amount),
    sgst_amount: num(it.sgst_amount),
    igst_amount: num(it.igst_amount),
    gst_rate: num(it.gst_rate || defaultRate),
    buy_unit: it.buy_unit || null,
    hsn_code: it.hsn_code || null,
  }))
  return { bytes: await generateReceiptPDF(order, lines, business), filename: await storeFileName('receipt', { number }), number, amount: order.total_amount, currency }
}

/** Sending as staff takes the chat from the assistant, like replying does. */
export async function takeChat(session: SessionRow, agent: AgentRef): Promise<SessionRow> {
  if (session.handler === 'human' && session.assigned_admin_id) return session
  await joinChat(session, agent)
  return (await getSessionRow(session.id)) ?? session
}

async function postPdf(session: SessionRow, agent: AgentRef, f: { bytes: Buffer; filename: string; text: string; entityType: string; entityId: string }) {
  let file
  try {
    file = await storeChatFile(session, agent.adminId, { bytes: f.bytes, name: f.filename, mime: 'application/pdf' })
  } catch (e) {
    if (e instanceof DriveError) throw new InboxError(e.message, e.status)
    throw e
  }
  return postMessage({ session, sender: 'admin', adminId: agent.adminId, text: f.text, attachments: [attachmentOf(file)], entityType: f.entityType, entityId: f.entityId })
}

/** The receipt as a PDF in the chat. Window open only. Recorded as a 'receipt' message so it is only sent once. */
export async function sendReceiptToChat(ctx: { session: SessionRow; agent: AgentRef }, orderId: string) {
  if (!windowOf(ctx.session).open) throw windowClosed()
  const r = await buildReceiptPdf(orderId)
  const session = await takeChat(ctx.session, ctx.agent)
  // INR reads as before (Indian grouping, up to two decimals); other currencies in their own symbol and digits.
  const amount = moneyText(r.amount, r.currency, { maximumFractionDigits: 2 })
  return postPdf(session, ctx.agent, { bytes: r.bytes, filename: r.filename, text: `Payment receipt ${r.number} · ${amount}`, entityType: 'receipt', entityId: orderId })
}

async function inChat(session: SessionRow, orderId: string): Promise<boolean> {
  const ctx = await buildOpsContext(session).catch(() => null)
  return !!ctx?.orders.some(o => o.id === orderId)
}

/** Renders and posts one document. 409 window_closed when the 24 h window is shut; 404 when it is not this chat's. */
export async function sendChatDocument(ctx: { session: SessionRow; admin: AdminJWTPayload; agent: AgentRef }, input: { doc: ChatDocKind; id: string }) {
  const { session, admin, agent } = ctx
  const { doc, id } = input
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new InboxError('Document not found', 404)
  if (!windowOf(session).open) throw windowClosed()

  if (doc === 'purchase_order') {
    const sup = await suppliersOf(session)
    const po = sup.length
      ? await queryOne<{ po_number: string; total: string }>(`SELECT po_number, total_amount::text AS total FROM purchase_orders WHERE id = $1 AND supplier_id = ANY($2::uuid[]) AND status <> 'draft'`, [id, sup.map(s => s.id)])
      : null
    if (!po) throw new InboxError('Purchase order not found for this supplier', 404)
    const res = await docServiceFetch(`/admin/inventory/po/${id}/pdf`, { adminId: admin.adminId, role: admin.role, scopes: admin.scopes ?? [] }).catch(() => null)
    if (!res?.ok) throw new InboxError('The purchase order PDF could not be made right now', 502)
    const taken = await takeChat(session, agent)
    return postPdf(taken, agent, { bytes: Buffer.from(await res.arrayBuffer()), filename: await storeFileName('purchase_order', { number: po.po_number }), text: `Purchase order ${po.po_number} · ${inr(po.total)}`, entityType: 'purchase_order', entityId: id })
  }

  if (!(await inChat(session, id))) throw new InboxError('Order not found for this customer', 404)

  if (doc === 'receipt') return sendReceiptToChat({ session, agent }, id)

  const o = await queryOne<any>(`SELECT order_number, invoice_number, irn_status, eway_bill_no, eway_bill_valid_upto FROM orders WHERE id = $1`, [id])
  if (!o) throw new InboxError('Order not found', 404)
  const taken = await takeChat(session, agent)

  if (doc === 'ewaybill') {
    if (!o.eway_bill_no) throw new InboxError('This order has no e-way bill', 422)
    const valid = dateIst(o.eway_bill_valid_upto)
    const text = `E-way bill ${o.eway_bill_no} for ${o.invoice_number ? `invoice ${o.invoice_number}` : `order #${o.order_number}`}${valid ? `, valid up to ${valid}` : ''}`
    return postMessage({ session: taken, sender: 'admin', adminId: agent.adminId, text, entityType: 'order', entityId: id })
  }

  if (doc === 'einvoice') {
    if (o.irn_status !== 'generated') throw new InboxError('This invoice has no e-invoice (IRN) yet', 422)
    const d = await loadDocument('invoice', id, admin)
    return postPdf(taken, agent, { bytes: d.bytes, filename: await storeFileName('invoice', { title: 'E-Invoice', number: d.number }), text: `E-invoice ${d.number} · ${inr(d.amount)}`, entityType: 'order', entityId: id })
  }

  // packing slip
  const built = await buildOrderDocuments({ orderIds: [id], docs: ['packing_slip'], labelSize: '4x6', admin }).catch(() => null)
  if (!built) throw new InboxError('The packing slip could not be made for this order', 502)
  return postPdf(taken, agent, { bytes: Buffer.from(built.pdf), filename: await storeFileName('packing_slip', { number: o.order_number }), text: `Packing slip · order #${o.order_number}`, entityType: 'order', entityId: id })
}
