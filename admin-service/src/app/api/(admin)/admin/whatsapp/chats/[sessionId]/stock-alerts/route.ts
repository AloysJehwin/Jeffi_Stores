import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminChat } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { parseBody } from '@/lib/shared/validate'
import { MAX_ALERT_ITEMS, pendingBackInStock, registerBackInStock } from '@/lib/whatsapp/stock-alerts'

export const dynamic = 'force-dynamic'

const schema = z.object({
  items: z.array(z.object({ productId: z.string().uuid(), variantId: z.string().uuid().nullish() })).min(1).max(MAX_ALERT_ITEMS),
})

// What this chat is already waiting for, so the picker can say so.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read')
  if (ctx instanceof NextResponse) return ctx
  const denied = needScope(ctx.admin, 'products:read')
  if (denied) return denied
  try {
    return NextResponse.json({ pending: await pendingBackInStock(ctx.session.id) })
  } catch (err) {
    console.error('[whatsapp] stock-alerts GET', err)
    return NextResponse.json({ error: 'The list could not be loaded.' }, { status: 500 })
  }
}

// "Notify when back in stock": registers the chat's phone (and the customer's email when known) for out-of-stock items.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const denied = needScope(ctx.admin, 'products:read')
  if (denied) return denied
  const parsed = parseBody(schema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await registerBackInStock(ctx.session, parsed.data.items))
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] stock-alerts POST', err)
    return NextResponse.json({ error: 'The notification could not be set up.' }, { status: 500 })
  }
}
