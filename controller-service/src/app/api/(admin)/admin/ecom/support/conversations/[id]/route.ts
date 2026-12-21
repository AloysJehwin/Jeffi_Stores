import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { getConversation, listMessages, listMessagesPage, markRead, tenantExists, updateConversation } from '@controller/lib/owner-support/store'
import { SUPPORT_STATUSES } from '@controller/lib/owner-support/types'
import { controllerApi } from '@/lib/i18n/api-text'
import { readHistoryQuery } from '@/lib/shared/chat-history'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const uuid = z.string().uuid()

/** One conversation with its messages and notes; opening it clears the unread count. ?limit: the newest page only. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  const q = readHistoryQuery(request.nextUrl.searchParams)
  if (q === 'bad') return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
  const conversation = await getConversation(id)
  if (!conversation) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  if (conversation.unread) await markRead(id)
  const page = q ? await listMessagesPage(id, q) : { messages: await listMessages(id) }
  return NextResponse.json({ conversation: { ...conversation, unread: 0 }, ...page })
}

const Patch = z
  .object({
    status: z.enum(SUPPORT_STATUSES).optional(),
    // A controller_users.id, never an admins.id. TODO(controller_users): check it exists.
    assigneeId: uuid.nullable().optional(),
    tenantId: uuid.nullable().optional(),
  })
  .refine(b => b.status !== undefined || b.assigneeId !== undefined || b.tenantId !== undefined, 'Nothing to change')

/** Status, assignee or the store it is about. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'manage')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const parsed = parseBody(Patch, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const before = uuid.safeParse(id).success ? await getConversation(id) : null
  if (!before) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  if (parsed.data.tenantId && !(await tenantExists(parsed.data.tenantId))) return NextResponse.json({ error: await controllerApi('storeNotFound') }, { status: 400 })
  const conversation = await updateConversation(id, parsed.data)
  const diff: Record<string, { from: unknown; to: unknown }> = {}
  if (parsed.data.status !== undefined) diff.status = { from: before.status, to: parsed.data.status }
  if (parsed.data.assigneeId !== undefined) diff.assigneeId = { from: before.assigneeId, to: parsed.data.assigneeId }
  if (parsed.data.tenantId !== undefined) diff.tenantId = { from: before.tenantId, to: parsed.data.tenantId }
  await auditSupport(p, { action: 'update', entityType: 'owner_support_conversation', entityId: id, summary: `Support conversation updated (${Object.keys(diff).join(', ')})`, diff }, request)
  return NextResponse.json({ conversation })
}
