import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { chatContext } from '@/lib/support/inbox/api/ops'

export const dynamic = 'force-dynamic'

// The operations panel beside a chat.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read')
  if (ctx instanceof NextResponse) return ctx
  return chatContext(ctx)
}
