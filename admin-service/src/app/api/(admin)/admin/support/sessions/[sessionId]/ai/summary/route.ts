import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { summarizeChat } from '@/lib/support/inbox/api/ai'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// (Re)write the chat summary.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:write')
  if (ctx instanceof NextResponse) return ctx
  return summarizeChat(ctx)
}
