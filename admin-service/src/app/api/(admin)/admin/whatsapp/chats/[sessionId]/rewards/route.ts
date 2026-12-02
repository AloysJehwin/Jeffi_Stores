import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { getChatRewards } from '@/lib/whatsapp/customer-money'

export const dynamic = 'force-dynamic'

// The customer's loyalty balance, referral link and rewards-game link; each null when unavailable.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read')
  if (ctx instanceof NextResponse) return ctx
  const denied = needScope(ctx.admin, 'customers:read')
  if (denied) return denied
  try {
    return NextResponse.json(await getChatRewards(ctx.session))
  } catch (err) {
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] rewards GET', err)
    return NextResponse.json({ error: 'The rewards could not be loaded.' }, { status: 500 })
  }
}
