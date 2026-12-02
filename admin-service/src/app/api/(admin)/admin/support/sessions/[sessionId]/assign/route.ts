import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { assignToMember } from '@/lib/support/inbox/api/ops'

export const dynamic = 'force-dynamic'

// Assign the chat to a team member (null = unassign).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:write')
  if (ctx instanceof NextResponse) return ctx
  return assignToMember(request, ctx)
}
