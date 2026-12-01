import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { translateMessage } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// Translate a message into the chosen language (reading, so read access is enough).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string; messageId: string }> }) {
  const { sessionId, messageId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read')
  if (ctx instanceof NextResponse) return ctx
  return translateMessage(request, ctx, messageId)
}
