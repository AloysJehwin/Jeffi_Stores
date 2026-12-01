import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { reaction } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// React to a message as the business ('' removes the reaction).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string; messageId: string }> }) {
  const { sessionId, messageId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  return reaction(request, ctx, messageId)
}
