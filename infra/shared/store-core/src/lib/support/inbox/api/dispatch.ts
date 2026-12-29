import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { agentRef } from '../../http'
import { findOrCreateWhatsAppChat, sendTemplateToChat } from '../chat'
import { inboxErrorResponse, needScope } from '../errors'
import { reopenOrRefuse } from './ops'
import { convertChatQuotation, sendDocumentToRecord } from '../record'
import { recordScopes, sendToChat } from '../send'
import { listInboxTemplates } from '../templates'
import type { AdminCtx, ChatCtx } from './ctx'

// Post-gate bodies of the routes that send something to a customer (templates, products, documents, payment asks).

// WhatsApp templates this store can send from the inbox, with their approval state. inbox: the WhatsApp page's number.
export async function templateList(via: 'customer' | 'inbox' = 'customer') {
  try {
    return NextResponse.json(await listInboxTemplates(via))
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] templates GET', err)
    return NextResponse.json({ error: 'Could not load the templates' }, { status: 500 })
  }
}

const templateSchema = z.object({ slug: z.string().min(1).max(120), variables: z.record(z.string(), z.string().max(1000)).default({}) })

// Send an approved WhatsApp template into the chat (works outside the 24 h window).
export async function sendChatTemplate(request: NextRequest, ctx: ChatCtx) {
  try {
    const closed = await reopenOrRefuse(ctx)
    if (closed) return closed
    const parsed = parseBody(templateSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const message = await sendTemplateToChat(ctx.session, { adminId: ctx.admin.adminId }, parsed.data)
    return NextResponse.json({ message })
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] template POST', err)
    return NextResponse.json({ error: 'Could not send the template' }, { status: 500 })
  }
}

const newChatSchema = z.object({
  phone: z.string().trim().min(5).max(24),
  name: z.string().trim().max(120).nullish(),
  slug: z.string().min(1).max(120),
  variables: z.record(z.string(), z.string().max(1000)).default({}),
})

// Start a WhatsApp conversation with a number: its open chat (or a new one) gets an approved template.
export async function startChat(request: NextRequest, { admin }: AdminCtx, via: 'customer' | 'inbox' = 'customer') {
  try {
    const parsed = parseBody(newChatSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const { session } = await findOrCreateWhatsAppChat({ phone: parsed.data.phone, name: parsed.data.name, via })
    await sendTemplateToChat(session, { adminId: admin.adminId }, { slug: parsed.data.slug, variables: parsed.data.variables })
    return NextResponse.json({ sessionId: session.id })
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] new-chat POST', err)
    return NextResponse.json({ error: 'Could not start the chat' }, { status: 500 })
  }
}

const id = z.string().uuid()
const sendSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('product'), productId: id, variantId: id.nullish() }),
  z.object({ kind: z.literal('document'), doc: z.enum(['invoice', 'quotation', 'order']), id }),
  z.object({ kind: z.literal('payment_link'), orderId: id }),
  z.object({ kind: z.literal('upi_qr'), orderId: id }),
  z.object({ kind: z.literal('order_status'), orderId: id }),
])

// Put a product, document, payment request or order update into the chat. 409 window_closed when only the 24 h window allows it.
export async function sendInChat(request: NextRequest, ctx: ChatCtx) {
  try {
    const closed = await reopenOrRefuse(ctx)
    if (closed) return closed
    const parsed = parseBody(sendSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    for (const scope of recordScopes(parsed.data)) {
      const denied = needScope(ctx.admin, scope)
      if (denied) return denied
    }
    const message = await sendToChat({ session: ctx.session, admin: ctx.admin, agent: await agentRef(ctx.admin) }, parsed.data)
    return NextResponse.json({ message })
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] send POST', err)
    return NextResponse.json({ error: 'Could not send that' }, { status: 500 })
  }
}

const documentSchema = z.object({ doc: z.enum(['invoice', 'quotation', 'order']), id: z.string().uuid() })

// "Send on WhatsApp" from an order, invoice or quotation page: opens the customer's chat when there is none.
export async function sendRecordDocument(request: NextRequest, { admin }: AdminCtx) {
  try {
    const parsed = parseBody(documentSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    for (const scope of recordScopes({ kind: 'document', ...parsed.data })) {
      const denied = needScope(admin, scope)
      if (denied) return denied
    }
    return NextResponse.json(await sendDocumentToRecord({ admin, agent: await agentRef(admin) }, parsed.data))
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] send-document POST', err)
    return NextResponse.json({ error: 'Could not send the document' }, { status: 500 })
  }
}

// Turn the customer's accepted quotation into an unpaid order (payment is never marked here).
export async function convertQuotation(ctx: ChatCtx, quotationId: string) {
  try {
    const denied = needScope(ctx.admin, 'quotations:write')
    if (denied) return denied
    return NextResponse.json(await convertChatQuotation(ctx.session, ctx.admin, quotationId))
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] quotation convert POST', err)
    return NextResponse.json({ error: 'Could not convert the quotation' }, { status: 500 })
  }
}
