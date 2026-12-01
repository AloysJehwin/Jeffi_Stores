import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminChat } from '@/lib/support/http'
import { inboxErrorResponse } from '@/lib/support/inbox/errors'
import { parseBody } from '@/lib/shared/validate'
import { draftQuoteFromMessages, MAX_DRAFT_MESSAGES } from '@/lib/whatsapp/quote-from-chat'

export const dynamic = 'force-dynamic'

const schema = z.object({ messageIds: z.array(z.string().uuid()).min(1).max(MAX_DRAFT_MESSAGES) })

// "AI → Quotation": a summary and the lines of what the selected messages ask for, matched to the catalog (nothing is saved).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const parsed = parseBody(schema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await draftQuoteFromMessages(ctx.session, parsed.data.messageIds))
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] ai quote-draft POST', err)
    return NextResponse.json({ error: 'The AI could not read those messages.' }, { status: 500 })
  }
}
