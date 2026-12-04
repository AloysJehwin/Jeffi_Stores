import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { typing } from '@/lib/whatsapp/api-actions'

export const dynamic = 'force-dynamic'

// Sends "typing…" on the customer's newest message while the agent types; passive so it doesn't count as presence.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write', { passive: true })
  if (ctx instanceof NextResponse) return ctx
  return typing(ctx)
}
