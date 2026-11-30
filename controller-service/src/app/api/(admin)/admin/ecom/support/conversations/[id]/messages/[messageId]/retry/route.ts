import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { retryTeamMessage } from '@controller/lib/owner-support/service'

export const dynamic = 'force-dynamic'

/** Send a failed reply again. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const p = await supportGate(request, 'reply')
  if (p instanceof NextResponse) return p
  const { id, messageId } = await params
  const uuid = z.string().uuid()
  if (!uuid.safeParse(id).success || !uuid.safeParse(messageId).success) return NextResponse.json({ error: 'Message not found' }, { status: 404 })
  const r = await retryTeamMessage(id, messageId, p.name)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await auditSupport(
    p,
    { action: 'send', entityType: 'owner_support_conversation', entityId: id, summary: `Support reply sent again: ${r.message.status}`, metadata: { messageId, status: r.message.status, error: r.message.error, retry: true } },
    request
  )
  return NextResponse.json({ message: r.message, conversation: r.conversation })
}
