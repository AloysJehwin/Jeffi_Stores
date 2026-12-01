import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { buildOpsContext } from '@/lib/support/inbox/context'

export const dynamic = 'force-dynamic'

// The operations panel beside a chat: customer, orders, quotations, payments, dues, WhatsApp window.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:read')
    if (ctx instanceof NextResponse) return ctx
    return NextResponse.json(await buildOpsContext(ctx.session))
  } catch (err) {
    console.error('[support] context GET', err)
    return NextResponse.json({ error: 'Could not load the customer details' }, { status: 500 })
  }
}
