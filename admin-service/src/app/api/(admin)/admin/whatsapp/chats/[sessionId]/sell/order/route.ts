import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { orderActionInfo } from '@/lib/whatsapp/orders'

export const dynamic = 'force-dynamic'

// One of this customer's orders with what the order-actions panel needs: line ids, the courier AWB, a pending address
// change request and an open return.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read')
  if (ctx instanceof NextResponse) return ctx
  const denied = needScope(ctx.admin, 'orders:read')
  if (denied) return denied
  try {
    return NextResponse.json({ order: await orderActionInfo(ctx.session, request.nextUrl.searchParams.get('orderId') ?? '') })
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] sell order GET', err)
    return NextResponse.json({ error: 'Could not load the order.' }, { status: 500 })
  }
}
