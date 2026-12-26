import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminChat, agentRef } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { parseBody } from '@/lib/shared/validate'
import { createChatOrder, priceCart, qrFirstSale, reorderPreview } from '@/lib/whatsapp/orders'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const item = z.object({ productId: z.string().uuid(), variantId: z.string().uuid().nullish(), qty: z.number().positive().max(100000), unit: z.string().max(20).nullish(), name: z.string().max(200).optional() })
const items = z.array(item).min(1).max(50)
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('preview'), items }),
  z.object({ action: z.literal('reorder_preview') }),
  z.object({ action: z.literal('create'), items, mode: z.enum(['unpaid', 'cash']), confirm: z.literal(true), cashReceived: z.boolean().optional() }),
  z.object({ action: z.literal('qr'), items, confirm: z.literal(true) }),
])

// Sell from the chat at catalog prices: preview a cart or the last order, create an unpaid order or a cash sale (both need
// confirm, cash also "cash received"), or put a one-time UPI QR in the chat (the invoice is made when the payment lands).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const parsed = parseBody(schema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  const body = parsed.data
  const denied = needScope(ctx.admin, body.action === 'preview' || body.action === 'reorder_preview' ? 'orders:read' : 'invoices:write')
  if (denied) return denied
  try {
    const norm = (list: z.infer<typeof items>) => list.map(i => ({ productId: i.productId, variantId: i.variantId ?? null, qty: i.qty, unit: i.unit, name: i.name }))
    if (body.action === 'preview') return NextResponse.json(await priceCart(norm(body.items)))
    if (body.action === 'reorder_preview') return NextResponse.json(await reorderPreview(ctx.session))
    if (body.action === 'create' && body.mode === 'cash' && body.cashReceived !== true) return NextResponse.json({ error: 'Confirm the cash was received' }, { status: 400 })
    const agent = await agentRef(ctx.admin)
    if (body.action === 'create') return NextResponse.json(await createChatOrder({ session: ctx.session, admin: ctx.admin, agent }, { items: norm(body.items), mode: body.mode }))
    return NextResponse.json(await qrFirstSale({ session: ctx.session, admin: ctx.admin, agent }, { items: norm(body.items) }))
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] sell POST', err)
    return NextResponse.json({ error: await adminApi('thatCouldNotBeDone') }, { status: 500 })
  }
}
