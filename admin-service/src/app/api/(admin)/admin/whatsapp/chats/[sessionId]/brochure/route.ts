import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminChat, agentRef } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { parseBody } from '@/lib/shared/validate'
import { MAX_BROCHURE_PRODUCTS, sendBrochureToChat } from '@/lib/whatsapp/brochure'

export const dynamic = 'force-dynamic'

const schema = z.object({
  productIds: z.array(z.string().uuid()).min(1).max(MAX_BROCHURE_PRODUCTS),
  showPrices: z.boolean().default(true),
  title: z.string().trim().max(120).nullish(),
})

// The picked products as a brochure PDF in the chat (kept in the chat's private Drive folder). Window open only (409 window_closed).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const denied = needScope(ctx.admin, 'products:read')
  if (denied) return denied
  const parsed = parseBody(schema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    const message = await sendBrochureToChat(ctx.session, parsed.data, await agentRef(ctx.admin))
    return NextResponse.json({ message })
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] brochure POST', err)
    return NextResponse.json({ error: 'The brochure could not be sent.' }, { status: 500 })
  }
}
