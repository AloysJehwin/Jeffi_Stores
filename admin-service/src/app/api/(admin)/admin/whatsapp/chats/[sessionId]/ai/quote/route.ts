import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { draftChatQuotation } from '@/lib/support/inbox/api/ai-cards'

export const dynamic = 'force-dynamic'

// A DRAFT quotation from what the customer asked for.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  return draftChatQuotation(request, ctx)
}
