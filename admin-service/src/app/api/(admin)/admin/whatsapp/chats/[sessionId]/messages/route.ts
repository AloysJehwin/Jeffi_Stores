import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { messagesGet, messagesPost } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// The conversation in the agent's language, a page at a time: ?before=<messageId>&limit=50.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read', { passive: true })
  if (ctx instanceof NextResponse) return ctx
  return messagesGet(request, ctx)
}

// Reply as the agent: text and/or Drive files, optionally quoting a message.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  return messagesPost(request, ctx)
}
