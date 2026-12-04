import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { block } from '@/lib/whatsapp/api-actions'

export const dynamic = 'force-dynamic'

// Block or unblock the chat's contact on the store's WhatsApp number.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  return block(request, ctx)
}
