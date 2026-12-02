import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminChat, agentRef } from '@/lib/support/http'
import { inboxErrorResponse } from '@/lib/support/inbox/errors'
import { parseBody } from '@/lib/shared/validate'
import { MAX_PRODUCTS, sendProductsToChat } from '@/lib/whatsapp/products'

export const dynamic = 'force-dynamic'

const schema = z.object({
  items: z.array(z.object({ productId: z.string().uuid(), variantId: z.string().uuid().nullish() })).min(1).max(MAX_PRODUCTS),
})

// Send the picked products: one message each, the image with name, price and the storefront link. Window open only (409 window_closed).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const parsed = parseBody(schema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    const messages = await sendProductsToChat(ctx.session, parsed.data.items.map(i => ({ productId: i.productId, variantId: i.variantId ?? null })), await agentRef(ctx.admin))
    return NextResponse.json({ messages })
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] products POST', err)
    return NextResponse.json({ error: 'The products could not be sent.' }, { status: 500 })
  }
}
