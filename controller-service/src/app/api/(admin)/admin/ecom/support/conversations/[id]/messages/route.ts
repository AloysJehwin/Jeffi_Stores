import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { postTeamMessage } from '@controller/lib/owner-support/service'
import { getConversation, listMessagesPage } from '@controller/lib/owner-support/store'
import { MAX_BODY } from '@controller/lib/owner-support/types'
import { controllerApi } from '@/lib/i18n/api-text'
import { HISTORY_PAGE, readHistoryQuery } from '@/lib/shared/chat-history'

export const dynamic = 'force-dynamic'

/** A page of the thread with its notes (?limit, ?before=<oldest held id>): the inbox's older history. Reading marks nothing. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  const q = readHistoryQuery(request.nextUrl.searchParams)
  if (q === 'bad') return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
  if (!(await getConversation(id))) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  return NextResponse.json(await listMessagesPage(id, q ?? { before: null, limit: HISTORY_PAGE }))
}

const Body = z.object({
  body: z.string().trim().min(1, 'Write a message').max(MAX_BODY),
  kind: z.enum(['message', 'note']).default('message'),
  aiDrafted: z.boolean().optional(),
})

/** A reply (sent over the conversation's channel; a failed send comes back as status failed) or an internal note. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const p = await supportGate(request, 'reply')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  const r = await postTeamMessage({ conversationId: id, kind: parsed.data.kind, body: parsed.data.body, authorId: p.controllerUserId, authorName: p.name, aiDrafted: parsed.data.aiDrafted })
  if (!r) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  if (parsed.data.kind === 'message') {
    await auditSupport(
      p,
      {
        action: 'send',
        entityType: 'owner_support_conversation',
        entityId: id,
        summary: `Support reply by ${r.conversation.channel}: ${r.message.status}`,
        metadata: { messageId: r.message.id, channel: r.conversation.channel, status: r.message.status, error: r.message.error, aiDrafted: !!parsed.data.aiDrafted },
      },
      request
    )
  }
  return NextResponse.json(r, { status: 201 })
}
