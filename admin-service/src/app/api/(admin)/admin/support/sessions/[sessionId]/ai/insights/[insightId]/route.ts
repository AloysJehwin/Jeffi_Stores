import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { actOnInsight } from '@/lib/support/inbox/api/ai-cards'

export const dynamic = 'force-dynamic'

// Send an insight's suggested reply as the agent (optionally edited), or dismiss the card.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string; insightId: string }> }) {
  const { sessionId, insightId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:write')
  if (ctx instanceof NextResponse) return ctx
  return actOnInsight(request, ctx, insightId)
}
