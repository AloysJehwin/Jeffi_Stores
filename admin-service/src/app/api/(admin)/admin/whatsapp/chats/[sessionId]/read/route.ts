import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { read } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// The agent has the chat open: its customer messages are read (blue ticks on WhatsApp). Sends read receipts to the customer, so it takes write access.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write', { passive: true })
  if (ctx instanceof NextResponse) return ctx
  return read(ctx)
}
