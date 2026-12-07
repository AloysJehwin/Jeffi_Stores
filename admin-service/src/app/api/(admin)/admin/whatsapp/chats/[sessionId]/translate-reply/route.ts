import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { translateChatReply } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// A draft reply in the customer's language, for the composer's preview. Sends nothing, so read access is enough.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read')
  if (ctx instanceof NextResponse) return ctx
  return translateChatReply(request, ctx)
}
