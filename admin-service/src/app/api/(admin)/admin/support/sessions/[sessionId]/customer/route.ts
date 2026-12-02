import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { saveChatCustomer } from '@/lib/support/inbox/api/ops'

export const dynamic = 'force-dynamic'

// Create (or link) the customer account for the chat's phone number.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:write')
  if (ctx instanceof NextResponse) return ctx
  return saveChatCustomer(request, ctx)
}
