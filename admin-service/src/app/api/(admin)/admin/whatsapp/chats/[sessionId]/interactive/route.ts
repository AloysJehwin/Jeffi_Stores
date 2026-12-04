import { NextRequest, NextResponse } from 'next/server'
import { adminChat, agentRef } from '@/lib/support/http'
import { reopenOrRefuse } from '@/lib/support/inbox/api/ops'
import { inboxErrorResponse } from '@/lib/support/inbox/errors'
import { parseBody } from '@/lib/shared/validate'
import { interactiveSchema, sendInteractiveToChat } from '@/lib/whatsapp/interactive'

export const dynamic = 'force-dynamic'

// Send reply buttons or a list message into the chat. Window open only (409 window_closed).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const closed = await reopenOrRefuse(ctx)
  if (closed) return closed
  const parsed = parseBody(interactiveSchema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    const message = await sendInteractiveToChat(ctx.session, parsed.data, await agentRef(ctx.admin))
    return NextResponse.json({ message })
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] interactive POST', err)
    return NextResponse.json({ error: 'The message could not be sent.' }, { status: 500 })
  }
}
