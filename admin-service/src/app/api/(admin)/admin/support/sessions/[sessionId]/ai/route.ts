import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { chatInsights } from '@/lib/support/inbox/api/ai'

export const dynamic = 'force-dynamic'

// What the inbox AI read in this chat (newest insight first) and the chat summary.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:read', { passive: true })
  if (ctx instanceof NextResponse) return ctx
  return chatInsights(ctx)
}
