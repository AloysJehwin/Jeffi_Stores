import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminChat, agentRef } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { parseBody } from '@/lib/shared/validate'
import { listChatLinks, sendLinkToChat } from '@/lib/whatsapp/links'

export const dynamic = 'force-dynamic'

const schema = z.object({ kind: z.enum(['offer', 'collection']), id: z.string().uuid() })

// The picker's Links tab: live offers and collections (categories), optionally filtered by ?q=.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read')
  if (ctx instanceof NextResponse) return ctx
  const denied = needScope(ctx.admin, 'products:read')
  if (denied) return denied
  try {
    return NextResponse.json({ links: await listChatLinks(request.nextUrl.searchParams.get('q') ?? '') })
  } catch (err) {
    console.error('[whatsapp] links GET', err)
    return NextResponse.json({ error: 'The links could not be loaded.' }, { status: 500 })
  }
}

// Send one as a short link with the inbox's UTM tags. Window open only (409 window_closed).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const denied = needScope(ctx.admin, 'products:read')
  if (denied) return denied
  const parsed = parseBody(schema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    const message = await sendLinkToChat(ctx.session, parsed.data, await agentRef(ctx.admin))
    return NextResponse.json({ message })
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] links POST', err)
    return NextResponse.json({ error: 'The link could not be sent.' }, { status: 500 })
  }
}
