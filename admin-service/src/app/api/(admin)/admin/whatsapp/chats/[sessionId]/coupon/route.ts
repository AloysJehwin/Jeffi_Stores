import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminChat, agentRef } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { parseBody } from '@/lib/shared/validate'
import { createAndSendCoupon } from '@/lib/whatsapp/customer-money'

export const dynamic = 'force-dynamic'

const schema = z.object({
  discountType: z.enum(['percentage', 'fixed']),
  value: z.number().positive().max(1_000_000),
  minOrder: z.number().min(0).max(10_000_000).default(0),
  validDays: z.number().int().min(1).max(365).default(30),
})

// Create a single-use coupon for the chat's customer and post the code. Window open only (409 window_closed).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const denied = needScope(ctx.admin, 'coupons:write')
  if (denied) return denied
  const parsed = parseBody(schema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await createAndSendCoupon(ctx.session, parsed.data, await agentRef(ctx.admin)))
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] coupon POST', err)
    return NextResponse.json({ error: 'The coupon could not be created.' }, { status: 500 })
  }
}
