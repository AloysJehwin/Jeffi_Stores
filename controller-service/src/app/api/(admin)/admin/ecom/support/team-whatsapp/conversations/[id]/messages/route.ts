import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { HISTORY_PAGE, readHistoryQuery } from '@/lib/shared/chat-history'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { addNote, sendText } from '@controller/lib/team-whatsapp/deliver'
import { refusalResponse } from '@controller/lib/team-whatsapp/refusal'
import { getConversationRow, messagesPage } from '@controller/lib/team-whatsapp/store'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const uuid = z.string().uuid()

/** A page of the chat with its notes (?limit, ?before=<oldest held id>), oldest first. Reading marks nothing. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  const q = readHistoryQuery(request.nextUrl.searchParams)
  if (q === 'bad') return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
  if (!(await getConversationRow(id))) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  return NextResponse.json(await messagesPage(id, q ?? { before: null, limit: HISTORY_PAGE }))
}

const Body = z.object({
  kind: z.enum(['text', 'note']).default('text'),
  body: z.string().trim().min(1, 'Write a message').max(4000),
})

/** A reply from the Team WhatsApp number (free text in the window, the support/reply template outside it) or a note. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'reply')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  const author = { id: p.controllerUserId, name: p.name }

  if (parsed.data.kind === 'note') {
    if (!(await getConversationRow(id))) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
    return NextResponse.json({ message: await addNote(id, author, parsed.data.body) }, { status: 201 })
  }
  const r = await sendText(id, author, parsed.data.body)
  if (!r.ok) return refusalResponse(r.code)
  await auditSupport(
    p,
    {
      action: 'send',
      entityType: 'team_wa_conversation',
      entityId: id,
      summary: `Team WhatsApp ${r.message.kind}: ${r.message.status}`,
      metadata: { messageId: r.message.id, kind: r.message.kind, status: r.message.status, error: r.message.error },
    },
    request
  )
  return NextResponse.json({ message: r.message }, { status: 201 })
}
