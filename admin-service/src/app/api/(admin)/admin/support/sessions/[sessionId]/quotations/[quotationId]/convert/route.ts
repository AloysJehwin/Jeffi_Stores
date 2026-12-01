import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { convertChatQuotation } from '@/lib/support/inbox/record'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'

export const dynamic = 'force-dynamic'

// Turn the customer's accepted quotation into an unpaid order (payment is never marked here).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string; quotationId: string }> }) {
  const { sessionId, quotationId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:write')
    if (ctx instanceof NextResponse) return ctx
    const denied = needScope(ctx.admin, 'quotations:write')
    if (denied) return denied
    return NextResponse.json(await convertChatQuotation(ctx.session, ctx.admin, quotationId))
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] quotation convert POST', err)
    return NextResponse.json({ error: 'Could not convert the quotation' }, { status: 500 })
  }
}
