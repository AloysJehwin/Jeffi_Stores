import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { share } from '@/lib/whatsapp/api-actions'

export const dynamic = 'force-dynamic'

// Send a location pin or contact cards into the chat (24 h window open).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  return share(request, ctx)
}
