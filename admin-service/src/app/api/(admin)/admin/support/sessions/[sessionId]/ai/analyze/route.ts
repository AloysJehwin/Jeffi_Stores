import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { analyzeChatMessage } from '@/lib/support/inbox/api/ai'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Read a customer message now (default: the latest one), e.g. to retry a failed reading.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:write')
  if (ctx instanceof NextResponse) return ctx
  return analyzeChatMessage(request, ctx)
}
