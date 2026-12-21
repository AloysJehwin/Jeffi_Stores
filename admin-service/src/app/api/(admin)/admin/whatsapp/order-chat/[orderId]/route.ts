import { NextRequest, NextResponse } from 'next/server'
import { adminFor, agentRef } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { parseBody } from '@/lib/shared/validate'
import { orderChatInfo, orderChatSchema, textOrderOnWhatsApp } from '@/lib/whatsapp/order-chat'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ orderId: string }> }

// "Text on WhatsApp" on an order: the store's own number, the customer's open chat and its 24 h window.
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await adminFor(request, 'whatsapp:read')
  if (admin instanceof NextResponse) return admin
  const denied = needScope(admin, 'orders:read')
  if (denied) return denied
  try {
    return NextResponse.json(await orderChatInfo((await params).orderId))
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[whatsapp] order-chat GET', err)
    return NextResponse.json({ error: 'Could not load the chat for this order' }, { status: 500 })
  }
}

// Text the order's customer from the store's own number: the edited message in an open window, else a template.
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  const denied = needScope(admin, 'orders:read')
  if (denied) return denied
  const parsed = parseBody(orderChatSchema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await textOrderOnWhatsApp(await agentRef(admin), (await params).orderId, parsed.data))
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[whatsapp] order-chat POST', err)
    return NextResponse.json({ error: 'Could not send on WhatsApp' }, { status: 500 })
  }
}
