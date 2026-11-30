import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { handleOwnerChat } from '@controller/lib/owner-support/inbound'
import { listMessages, ownerConversationRow } from '@controller/lib/owner-support/store'
import { MAX_BODY, type HelpChatResponse, type OwnerMessage } from '@controller/lib/owner-support/types'

export const dynamic = 'force-dynamic'

// The ecom dashboard's Help chat: the signed-in owner's conversation about the store they have selected. The owner
// sees the replies, whichever channel they went out on, but never internal notes or who on the team wrote.

const toChat = (m: OwnerMessage) => ({ id: m.id, from: m.sender === 'owner' ? ('owner' as const) : ('team' as const), body: m.body, channel: m.channel, at: m.createdAt })

async function thread(ownerId: string, tenantId: string): Promise<HelpChatResponse> {
  const row = await ownerConversationRow(ownerId, tenantId)
  if (!row) return { conversationId: null, status: null, messages: [] }
  const messages = (await listMessages(row.id, { notes: false })).filter(m => m.sender === 'owner' || (m.sender === 'admin' && m.status !== 'failed'))
  return { conversationId: row.id, status: row.status, messages: messages.map(toChat) }
}

export async function GET(request: NextRequest) {
  const g = await ownerApi(request)
  if (g instanceof NextResponse) return g
  return NextResponse.json(await thread(g.owner.id, g.tenant.id))
}

const Body = z.object({ text: z.string().trim().min(1, 'Write a message').max(MAX_BODY) })

export async function POST(request: NextRequest) {
  const g = await ownerApi(request)
  if (g instanceof NextResponse) return g
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  await handleOwnerChat({ id: g.owner.id, email: g.owner.email, name: g.owner.name }, g.tenant.id, parsed.data.text)
  return NextResponse.json(await thread(g.owner.id, g.tenant.id), { status: 201 })
}
