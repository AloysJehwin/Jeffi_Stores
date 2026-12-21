import { NextResponse, type NextRequest } from 'next/server'
import { controllerRoute } from '@controller/lib/team-access/http'
import { conversationExists, conversationTitle, listMessages, messagesPage, ownsConversation } from '@controller/lib/controller-agent/conversations'
import { readHistoryQuery } from '@/lib/shared/chat-history'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return controllerRoute(req, 'overview:read', async s => {
    // ?limit (and ?before): one page of the history contract; without them, every message as before.
    const q = readHistoryQuery(req.nextUrl.searchParams)
    if (q === 'bad') return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
    if (!(await ownsConversation(s.userId, id))) {
      return (await conversationExists(id))
        ? NextResponse.json({ error: 'This conversation belongs to someone else.' }, { status: 403 })
        : NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })
    }
    const page = q ? await messagesPage(id, q) : { messages: await listMessages(id) }
    return { ...page, title: await conversationTitle(id), shared: false, readOnly: false, ownerName: null }
  })
}
