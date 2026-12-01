import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminChat, agentRef } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { parseBody } from '@/lib/shared/validate'
import { CHAT_DOC_KINDS, CHAT_DOC_SCOPE, listChatDocuments, sendChatDocument } from '@/lib/whatsapp/documents'

export const dynamic = 'force-dynamic'

const schema = z.object({ doc: z.enum(CHAT_DOC_KINDS), id: z.string().uuid() })

// What can be sent from this chat: receipts, packing slips, e-invoices, e-way bills and, in a supplier's chat, purchase orders.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read')
  if (ctx instanceof NextResponse) return ctx
  try {
    return NextResponse.json(await listChatDocuments(ctx.session, ctx.admin))
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] documents GET', err)
    return NextResponse.json({ error: 'Could not load the documents.' }, { status: 500 })
  }
}

// Render one document and post it in the chat (its private Drive folder). Window open only (409 window_closed).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const parsed = parseBody(schema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  const denied = needScope(ctx.admin, CHAT_DOC_SCOPE[parsed.data.doc])
  if (denied) return denied
  try {
    const message = await sendChatDocument({ session: ctx.session, admin: ctx.admin, agent: await agentRef(ctx.admin) }, parsed.data)
    return NextResponse.json({ message })
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] documents POST', err)
    return NextResponse.json({ error: 'The document could not be sent.' }, { status: 500 })
  }
}
