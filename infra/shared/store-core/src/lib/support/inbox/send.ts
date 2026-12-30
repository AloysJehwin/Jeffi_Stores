import 'server-only'
import { queryOne, resolveRequestTenant } from '@/lib/shared/db'
import { DriveError, signFile, type DriveFileRow } from '@/lib/drive/files'
import { sendByTemplate, type SendResult } from '@/lib/shared/send-by-template'
import { chatAudience } from '@/lib/whatsapp/scope'
import { normalizeWhatsAppPhone } from '@/lib/shared/whatsapp'
import { createOrderPaymentLink, PaymentLinkError } from '@/lib/payments/payment-link'
import { startUpiPayment, upgPayPayload, UpiUnavailableError } from '@/lib/payments/upi/service'
import { getUpiIntent } from '@/lib/payments/upi/intents'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { orderUrlById } from '@/lib/shared/customer-links'
import { openReplyContextSafe, recordContextSend } from '@/lib/replies/context'
import { withReplyContext } from '@/lib/replies/scope'
import { amountText } from '@/lib/replies/money'
import { getSessionRow, type SessionRow } from '../sessions'
import { postMessage, type AttachmentInput } from '../messages'
import { joinChat, type AgentRef } from '../admin'
import type { SupportMessage } from '../types'
import { attachmentOf, storeChatFile } from './files'
import { chatPhone, chatProvider, inIndia, inr, isWhatsAppChat, parcelWord, windowOf } from './common'
import { inboxCapabilities } from './context'
import { loadDocument, type AdminClaims, type DocKind } from './documents'
import { askedText } from './asked'
import { loadMatch } from './catalog'
import { InboxError, windowClosed } from './errors'
import { mayContactBuyer, NO_BUYER_CONTACT } from '@/lib/marketplace/buyer-contact'
import { resilientFetch } from '@jeffi/resilience'

export type SendInput =
  | { kind: 'product'; productId: string; variantId?: string | null }
  | { kind: 'document'; doc: DocKind; id: string }
  | { kind: 'payment_link'; orderId: string }
  | { kind: 'upi_qr'; orderId: string }
  | { kind: 'order_status'; orderId: string }

export interface SendCtx {
  session: SessionRow
  admin: AdminClaims
  agent: AgentRef
}

/** The record's own scopes on top of customers:write. */
export function recordScopes(input: SendInput): string[] {
  switch (input.kind) {
    case 'product': return []
    case 'document': return [input.doc === 'quotation' ? 'quotations:read' : input.doc === 'invoice' ? 'invoices:read' : 'orders:read']
    case 'upi_qr': return ['orders:read', 'financial:read']
    default: return ['orders:read']
  }
}

/** Web and app chats have no 24 h rule; a WhatsApp chat sends free-form only while its window is open. */
export const inWindow = (s: SessionRow) => !isWhatsAppChat(s) || windowOf(s).open

const firstName = (n: string | null | undefined) => String(n ?? '').trim().split(/\s+/)[0] || 'there'
const label = (s: string | null | undefined) => String(s ?? '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())

/** Sending as an agent takes the chat from the assistant, like replying does. */
async function takeChat({ session, agent }: SendCtx): Promise<SessionRow> {
  if (session.handler === 'human' && session.assigned_admin_id) return session
  const joined = await joinChat(session, agent)
  return (await getSessionRow(session.id)) ?? joined
}

async function keep(session: SessionRow, adminId: string, f: { bytes: Buffer; name: string; mime: string }): Promise<DriveFileRow> {
  try {
    return await storeChatFile(session, adminId, f)
  } catch (e) {
    if (e instanceof DriveError) throw new InboxError(e.message, e.status)
    throw e
  }
}

/** An approved template through messaging-service; its failure is the agent's to read. */
async function sendTemplate(session: SessionRow, t: { slug: string; variables: Record<string, string>; buttonUrl?: string; mediaUrl?: string; mediaFilename?: string }): Promise<SendResult> {
  const to = normalizeWhatsAppPhone(await chatPhone(session))
  if (!to) throw new InboxError('This chat has no WhatsApp number', 422)
  const r = await sendByTemplate({ channel: 'whatsapp', audience: chatAudience(session), to, ...t })
  if (r.status === 'failed' || r.status === 'skipped') {
    throw new InboxError(r.status === 'skipped' ? 'WhatsApp is switched off for this store (Site Controls)' : r.error || 'WhatsApp did not accept the message', 502)
  }
  return r
}

/** What the thread shows for something sent as a template, already delivered. */
async function recordSent(session: SessionRow, adminId: string, r: SendResult, o: { text: string; attachments?: AttachmentInput[]; entityType: string; entityId: string }): Promise<SupportMessage> {
  return postMessage({
    session,
    sender: 'admin',
    adminId,
    text: r.body || o.text,
    attachments: o.attachments,
    channel: 'whatsapp',
    status: 'sent',
    provider: await chatProvider(session),
    providerSid: r.providerSid ?? null,
    entityType: o.entityType,
    entityId: o.entityId,
    inbound: true,
  })
}

async function fetchImage(url: string): Promise<{ bytes: Buffer; mime: string } | null> {
  try {
    const abs = url.startsWith('/') ? `${await storeBaseUrlAsync()}${url}` : url
    if (!/^https?:\/\//i.test(abs)) return null
    const res = await resilientFetch('media-fetch', abs, { signal: AbortSignal.timeout(8000), cache: 'no-store' }, { timeoutMs: 0 })
    const mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!res.ok || !mime.startsWith('image/')) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    return bytes.length && bytes.length <= 8 * 1024 * 1024 ? { bytes, mime } : null
  } catch {
    return null
  }
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }

async function sendProduct(ctx: SendCtx, input: Extract<SendInput, { kind: 'product' }>): Promise<SupportMessage> {
  if (!inWindow(ctx.session)) throw windowClosed()
  const m = await loadMatch(input.productId, input.variantId)
  if (!m) throw new InboxError('That product is not available', 404)
  const session = await takeChat(ctx)
  const attachments: AttachmentInput[] = []
  const img = m.imageUrl ? await fetchImage(m.imageUrl) : null
  if (img) {
    const f = await keep(session, ctx.agent.adminId, { ...img, name: `${m.sku || m.name}.${EXT[img.mime] ?? 'jpg'}` }).catch(() => null)
    if (f) attachments.push(attachmentOf(f))
  }
  return postMessage({
    session,
    sender: 'admin',
    adminId: ctx.agent.adminId,
    text: `${m.name} — ${await askedText(m, session.customer_lang)}${m.url ? `\n${m.url}` : ''}`,
    attachments,
    entityType: 'product',
    entityId: m.productId,
  })
}

/** Sends a PDF: as the chat's own attachment in the window, else through the provider's document / link template. */
export async function sendDocumentToChat(ctx: SendCtx, input: { doc: DocKind; id: string }): Promise<SupportMessage> {
  const doc = await loadDocument(input.doc, input.id, ctx.admin)
  const session = await takeChat(ctx)
  const file = await keep(session, ctx.agent.adminId, { bytes: doc.bytes, name: doc.filename, mime: 'application/pdf' })
  const attachments = [attachmentOf(file)]
  const phone = await chatPhone(session)
  // The customer's "ok, go ahead" to a quotation is read by the replies engine against this question.
  const opened = doc.quotation
    ? await openReplyContextSafe({ scenario: 'quotation', entityType: 'quotations', entityId: doc.entityId, userId: session.user_id, email: doc.quotation.email?.toLowerCase() ?? null, phone })
    : null
  const scope = opened ? { contextId: opened.context.id, replyTo: opened.replyTo, entityType: 'quotations', entityId: doc.entityId } : null
  const money = await amountText(inr, doc.currency)
  const text = `${doc.label === 'quotation' ? 'Quotation' : 'Invoice'} ${doc.number} · ${money(doc.amount)}${doc.viewUrl ? `\n${doc.viewUrl}` : ''}`
  const entity = { entityType: doc.entityType, entityId: doc.entityId }

  if (inWindow(session)) {
    const m = await withReplyContext(scope, () => postMessage({ session, sender: 'admin', adminId: ctx.agent.adminId, text, attachments, ...entity }))
    if (opened) {
      const sent = await queryOne<{ provider_sid: string | null }>(`SELECT provider_sid FROM support_messages WHERE id = $1`, [m.id])
      if (sent?.provider_sid) await recordContextSend(opened.context.id, { channel: 'whatsapp', providerSid: sent.provider_sid })
    }
    return m
  }

  const provider = await chatProvider(session)
  const amount = money(doc.amount)
  let tpl: Parameters<typeof sendTemplate>[1]
  if (provider === 'meta') {
    tpl = {
      slug: `${doc.doc}/document`,
      variables: { '1': firstName(session.contact_name || doc.customerName), '2': doc.number, '3': amount },
      mediaUrl: await signFile(file, { ttlSeconds: 900 }),
      mediaFilename: doc.filename,
    }
  } else {
    if (!doc.viewUrl) throw windowClosed()
    tpl = doc.doc === 'quotation'
      ? { slug: 'quotation/ready', variables: { '1': doc.number, '2': doc.viewUrl } }
      : { slug: 'invoice/ready', variables: { '1': doc.number, '2': amount, '3': doc.viewUrl } }
  }
  const r = await withReplyContext(scope, () => sendTemplate(session, tpl))
  return recordSent(session, ctx.agent.adminId, r, { text, attachments, ...entity })
}

interface OrderRow {
  id: string
  order_number: string
  total: number
  currency?: string | null
  status: string
  payment_status: string | null
  user_id: string | null
  name: string | null
  awb_number: string | null
  courier_name?: string | null
  shipping_method: string | null
  tracking_url: string | null
  source?: string | null
}

async function loadOrder(id: string): Promise<OrderRow> {
  const o = /^[0-9a-f-]{36}$/i.test(id)
    ? await queryOne<OrderRow>(
        `SELECT o.id::text, o.order_number, o.total_amount::float AS total, o.currency, o.status, o.payment_status, o.user_id::text, o.awb_number, o.courier_name, o.shipping_method, o.tracking_url, o.source,
                COALESCE(NULLIF(o.customer_name, ''), NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), '')) AS name
           FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
        [id]
      )
    : null
  if (!o) throw new InboxError('Order not found', 404)
  if (!mayContactBuyer(o.source)) throw new InboxError(NO_BUYER_CONTACT, 409)
  return o
}

function mustBePayable(o: OrderRow) {
  if (o.payment_status === 'paid') throw new InboxError('This order is already paid', 409)
  if (['cancelled', 'returned'].includes(o.status)) throw new InboxError('This order was cancelled, so it cannot be paid', 409)
}

async function sendPaymentLink(ctx: SendCtx, input: Extract<SendInput, { kind: 'payment_link' }>): Promise<SupportMessage> {
  const o = await loadOrder(input.orderId)
  mustBePayable(o)
  if (!(await inboxCapabilities(null)).paymentLink) throw new InboxError('Online payments are not set up for this store', 409)
  const open = inWindow(ctx.session)
  let url: string
  try {
    url = (await createOrderPaymentLink(o.id, 48, false)).paymentLinkUrl
  } catch (e) {
    if (e instanceof PaymentLinkError) throw new InboxError(e.message, e.status)
    throw new InboxError('The payment link could not be made right now', 502)
  }
  const session = await takeChat(ctx)
  const money = await amountText(inr, o.currency)
  const text = `Pay ${money(o.total)} for order #${o.order_number}: ${url}`
  const entity = { entityType: 'order', entityId: o.id }
  if (open) return postMessage({ session, sender: 'admin', adminId: ctx.agent.adminId, text, ...entity })
  const r = await sendTemplate(session, {
    slug: 'payment/request',
    variables: { '1': firstName(session.contact_name || o.name), '2': `order #${o.order_number}`, '3': money(o.total) },
    buttonUrl: url,
  })
  return recordSent(session, ctx.agent.adminId, r, { text, ...entity })
}

async function sendUpiQr(ctx: SendCtx, input: Extract<SendInput, { kind: 'upi_qr' }>): Promise<SupportMessage> {
  if (!inWindow(ctx.session)) throw windowClosed()
  const o = await loadOrder(input.orderId)
  mustBePayable(o)
  if (!(await inboxCapabilities(null)).upiQr) throw new InboxError("This store has no UPI ID set up to collect payments on. Add it in Settings, or send a payment link.", 409)
  const store = await getStoreIdentity().then(i => i.name).catch(() => 'the store')
  let payload: Awaited<ReturnType<typeof upgPayPayload>> = null
  try {
    const started = await startUpiPayment({
      purpose: 'order',
      amountPaise: Math.round(o.total * 100),
      tenant: await resolveRequestTenant().then(t => (t ? { tenantId: t.tenantId, slug: t.slug } : null)),
      refs: { orderId: o.id, ...(o.user_id ? { userId: o.user_id } : {}) },
      returnTo: `/account/orders/${o.id}`,
      redirectBase: await storeBaseUrlAsync(),
      reference: o.order_number,
      payeeName: store,
    })
    const intent = started.mode === 'upg' ? await getUpiIntent(started.intentId) : null
    payload = intent ? await upgPayPayload(intent) : null
  } catch (e) {
    if (e instanceof UpiUnavailableError) throw new InboxError(e.message, 409)
    throw new InboxError('The UPI QR could not be made right now', 502)
  }
  if (!payload) throw new InboxError("This store's UPI setup cannot make a QR. Send a payment link instead.", 409)
  const session = await takeChat(ctx)
  const png = Buffer.from(payload.qrDataUrl.replace(/^data:image\/png;base64,/, ''), 'base64')
  const f = await keep(session, ctx.agent.adminId, { bytes: png, name: `UPI-${o.order_number}.png`, mime: 'image/png' })
  const money = await amountText(inr, o.currency)
  return postMessage({
    session,
    sender: 'admin',
    adminId: ctx.agent.adminId,
    text: `Scan to pay ${money(o.total)} to ${store} (UPI) for order #${o.order_number}. Open any UPI app, scan this QR and pay, then send us the screenshot.`,
    attachments: [attachmentOf(f)],
    entityType: 'order',
    entityId: o.id,
  })
}

async function sendOrderStatus(ctx: SendCtx, input: Extract<SendInput, { kind: 'order_status' }>): Promise<SupportMessage> {
  const o = await loadOrder(input.orderId)
  const session = await takeChat(ctx)
  const entity = { entityType: 'order', entityId: o.id }
  if (!inWindow(ctx.session)) {
    const r = await sendTemplate(session, { slug: 'chat/start', variables: { '1': firstName(session.contact_name || o.name), '2': `your order #${o.order_number}` } })
    return recordSent(session, ctx.agent.adminId, r, { text: `Update about your order #${o.order_number}`, ...entity })
  }
  const link = o.tracking_url || (await orderUrlById(o.id).catch(() => null))
  const [money, india] = await Promise.all([amountText(inr, o.currency), inIndia()])
  // Abroad the carrier staff typed in says who brings it.
  const via = india ? o.shipping_method && `via ${o.shipping_method}` : o.courier_name && `with ${o.courier_name}`
  const lines = [
    `Order #${o.order_number}: ${label(o.status)}`,
    `Payment: ${label(o.payment_status ?? 'pending')} (${money(o.total)})`,
    o.awb_number ? `Shipped${via ? ` ${via}` : ''} · ${parcelWord(india)} ${o.awb_number}` : null,
    link ? `${o.tracking_url ? 'Track it' : 'Details'}: ${link}` : null,
  ].filter(Boolean)
  return postMessage({ session, sender: 'admin', adminId: ctx.agent.adminId, text: lines.join('\n'), ...entity })
}

export async function sendToChat(ctx: SendCtx, input: SendInput): Promise<SupportMessage> {
  switch (input.kind) {
    case 'product': return sendProduct(ctx, input)
    case 'document': return sendDocumentToChat(ctx, input)
    case 'payment_link': return sendPaymentLink(ctx, input)
    case 'upi_qr': return sendUpiQr(ctx, input)
    case 'order_status': return sendOrderStatus(ctx, input)
  }
}
