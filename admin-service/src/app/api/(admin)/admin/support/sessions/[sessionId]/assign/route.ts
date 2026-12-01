import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { adminChat, agentRef } from '@/lib/support/http'
import { assignChat } from '@/lib/support/inbox/assign'

export const dynamic = 'force-dynamic'

const schema = z.object({ adminId: z.string().uuid().nullable() })

// Assign the chat to a team member (null = unassign).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:write')
    if (ctx instanceof NextResponse) return ctx
    if (ctx.session.status !== 'open') return NextResponse.json({ error: 'This chat is closed' }, { status: 409 })
    const parsed = parseBody(schema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const me = await agentRef(ctx.admin)
    const r = await assignChat(sessionId, me, parsed.data.adminId)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 422 })
    return NextResponse.json({ session: r.session })
  } catch (err) {
    console.error('[support] assign POST', err)
    return NextResponse.json({ error: 'Could not assign the chat' }, { status: 500 })
  }
}
