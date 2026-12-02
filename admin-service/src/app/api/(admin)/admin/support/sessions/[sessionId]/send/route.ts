import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { sendInChat } from '@/lib/support/inbox/api/dispatch'

export const dynamic = 'force-dynamic'

// Put a product, document, payment request or order update into the chat. 409 window_closed when only the 24 h window allows it.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:write')
  if (ctx instanceof NextResponse) return ctx
  return sendInChat(request, ctx)
}
