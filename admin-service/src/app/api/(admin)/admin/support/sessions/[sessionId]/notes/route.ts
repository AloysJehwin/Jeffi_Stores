import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { addChatNote, chatNotes } from '@/lib/support/inbox/api/ops'

export const dynamic = 'force-dynamic'

// Internal notes: staff only, never sent to the customer.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:read')
  if (ctx instanceof NextResponse) return ctx
  return chatNotes(ctx)
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:write')
  if (ctx instanceof NextResponse) return ctx
  return addChatNote(request, ctx)
}
