import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { adminChat, agentRef } from '@/lib/support/http'
import { recordScopes, sendToChat } from '@/lib/support/inbox/send'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'

export const dynamic = 'force-dynamic'

const id = z.string().uuid()
const schema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('product'), productId: id, variantId: id.nullish() }),
  z.object({ kind: z.literal('document'), doc: z.enum(['invoice', 'quotation', 'order']), id }),
  z.object({ kind: z.literal('payment_link'), orderId: id }),
  z.object({ kind: z.literal('upi_qr'), orderId: id }),
  z.object({ kind: z.literal('order_status'), orderId: id }),
])

// Put a product, document, payment request or order update into the chat. 409 window_closed when only the 24 h window allows it.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:write')
    if (ctx instanceof NextResponse) return ctx
    if (ctx.session.status !== 'open') return NextResponse.json({ error: 'This chat is closed' }, { status: 409 })
    const parsed = parseBody(schema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    for (const scope of recordScopes(parsed.data)) {
      const denied = needScope(ctx.admin, scope)
      if (denied) return denied
    }
    const message = await sendToChat({ session: ctx.session, admin: ctx.admin, agent: await agentRef(ctx.admin) }, parsed.data)
    return NextResponse.json({ message })
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] send POST', err)
    return NextResponse.json({ error: 'Could not send that' }, { status: 500 })
  }
}
