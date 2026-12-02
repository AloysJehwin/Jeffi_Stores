import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { confirmChatPayment } from '@/lib/support/inbox/api/ai-cards'

export const dynamic = 'force-dynamic'

// Put the UTR read from a payment screenshot on the order's UPI payment; never approves it.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:write')
  if (ctx instanceof NextResponse) return ctx
  return confirmChatPayment(request, ctx)
}
