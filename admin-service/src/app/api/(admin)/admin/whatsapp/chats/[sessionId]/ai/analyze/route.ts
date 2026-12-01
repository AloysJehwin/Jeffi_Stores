import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { analyzeChatMessage } from '@/lib/support/inbox/api/ai'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Read a customer message now (default: the latest one).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  return analyzeChatMessage(request, ctx)
}
