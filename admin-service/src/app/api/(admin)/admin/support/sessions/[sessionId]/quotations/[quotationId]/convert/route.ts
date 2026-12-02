import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { convertQuotation } from '@/lib/support/inbox/api/dispatch'

export const dynamic = 'force-dynamic'

// Turn the customer's accepted quotation into an unpaid order (payment is never marked here).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string; quotationId: string }> }) {
  const { sessionId, quotationId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:write')
  if (ctx instanceof NextResponse) return ctx
  return convertQuotation(ctx, quotationId)
}
