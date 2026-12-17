import { NextResponse, type NextRequest } from 'next/server'
import { controllerRoute } from '@controller/lib/team-access/http'
import { conversationExists, conversationTitle, listMessages, ownsConversation } from '@controller/lib/controller-agent/conversations'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return controllerRoute(req, 'overview:read', async s => {
    if (!(await ownsConversation(s.userId, id))) {
      return (await conversationExists(id))
        ? NextResponse.json({ error: 'This conversation belongs to someone else.' }, { status: 403 })
        : NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })
    }
    return { messages: await listMessages(id), title: await conversationTitle(id), shared: false, readOnly: false, ownerName: null }
  })
}
