import { NextResponse, type NextRequest } from 'next/server'
import { controllerRoute } from '@controller/lib/team-access/http'
import { deleteConversation, updateConversation } from '@controller/lib/controller-agent/conversations'

export const dynamic = 'force-dynamic'

const NOT_FOUND = () => NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })

// Rename a chat (owner only). `shared` is accepted and ignored: controller chats are private.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return controllerRoute(req, 'overview:read', async s => {
    const body = (await req.json().catch(() => ({}))) as { title?: unknown }
    const patch: { title?: string } = {}
    if (typeof body.title === 'string') patch.title = body.title
    return (await updateConversation(s.userId, id, patch)) ? { ok: true } : NOT_FOUND()
  })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return controllerRoute(req, 'overview:read', async s => ((await deleteConversation(s.userId, id)) ? { ok: true } : NOT_FOUND()))
}
