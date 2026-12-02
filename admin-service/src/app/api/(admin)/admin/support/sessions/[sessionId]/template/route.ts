import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { sendChatTemplate } from '@/lib/support/inbox/api/dispatch'

export const dynamic = 'force-dynamic'

// Send an approved WhatsApp template into the chat (works outside the 24 h window).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:write')
  if (ctx instanceof NextResponse) return ctx
  return sendChatTemplate(request, ctx)
}
