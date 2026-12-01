import { NextRequest, NextResponse } from 'next/server'
import { adminChat, agentRef } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { getChatDues, sendStatement } from '@/lib/whatsapp/customer-money'

export const dynamic = 'force-dynamic'

// GET: the customer's unpaid orders, total due and credit. POST: one message with the statement and a payment link per order.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read')
  if (ctx instanceof NextResponse) return ctx
  const denied = needScope(ctx.admin, 'orders:read') ?? needScope(ctx.admin, 'financial:read')
  if (denied) return denied
  try {
    return NextResponse.json(await getChatDues(ctx.session))
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] statement GET', err)
    return NextResponse.json({ error: 'The dues could not be loaded.' }, { status: 500 })
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const denied = needScope(ctx.admin, 'orders:read') ?? needScope(ctx.admin, 'financial:read')
  if (denied) return denied
  try {
    return NextResponse.json(await sendStatement(ctx.session, await agentRef(ctx.admin)))
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] statement POST', err)
    return NextResponse.json({ error: 'The statement could not be sent.' }, { status: 500 })
  }
}
