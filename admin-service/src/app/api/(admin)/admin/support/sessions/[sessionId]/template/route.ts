import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { adminChat } from '@/lib/support/http'
import { sendTemplateToChat } from '@/lib/support/inbox/chat'
import { inboxErrorResponse } from '@/lib/support/inbox/errors'

export const dynamic = 'force-dynamic'

const schema = z.object({ slug: z.string().min(1).max(120), variables: z.record(z.string(), z.string().max(1000)).default({}) })

// Send an approved WhatsApp template into the chat (works outside the 24 h window).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:write')
    if (ctx instanceof NextResponse) return ctx
    if (ctx.session.status !== 'open') return NextResponse.json({ error: 'This chat is closed' }, { status: 409 })
    const parsed = parseBody(schema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const message = await sendTemplateToChat(ctx.session, { adminId: ctx.admin.adminId }, parsed.data)
    return NextResponse.json({ message })
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] template POST', err)
    return NextResponse.json({ error: 'Could not send the template' }, { status: 500 })
  }
}
