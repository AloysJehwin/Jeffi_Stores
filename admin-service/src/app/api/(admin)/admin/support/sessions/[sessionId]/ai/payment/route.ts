import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { hasScope } from '@/lib/auth/scopes'
import { adminChat } from '@/lib/support/http'
import { getInsight, updateInsight } from '@/lib/support/wa-ai/insights'
import { confirmUpgUtr, UpiConfirmError } from '@/lib/payments/upi/settle'

export const dynamic = 'force-dynamic'

const schema = z.object({ insightId: z.string().uuid() })

// Put the UTR read from a payment screenshot on the order's UPI payment so it waits on the confirmation card for
// approval. Never approves: a person decides there.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:write')
    if (ctx instanceof NextResponse) return ctx
    if (!hasScope(ctx.admin.role, ctx.admin.scopes, 'financial:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    const parsed = parseBody(schema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const insight = await getInsight(parsed.data.insightId)
    if (!insight || insight.sessionId !== sessionId) return NextResponse.json({ error: 'Insight not found' }, { status: 404 })
    const pay = insight.payment
    if (!pay?.utr) return NextResponse.json({ error: 'No UTR could be read from this screenshot. Ask the customer for it.' }, { status: 400 })
    if (!pay.intent) return NextResponse.json({ error: 'No open payment for this amount was found. Check the order or ask the customer.' }, { status: 404 })
    try {
      const intent = await confirmUpgUtr(pay.intent.id, pay.utr)
      await updateInsight(insight.id, { payment: { ...pay, intent: { ...pay.intent, status: intent.status } } })
      return NextResponse.json({ status: intent.status })
    } catch (err) {
      if (err instanceof UpiConfirmError) {
        const message = /^This payment is (pending|queued|active|processing)$/.test(err.message)
          ? 'That payment is still open, so it cannot take a UTR yet. Let it finish or expire, or approve it from the order.'
          : err.message
        return NextResponse.json({ error: message }, { status: err.status })
      }
      throw err
    }
  } catch (err) {
    console.error('[support] ai payment POST', err)
    return NextResponse.json({ error: 'The payment could not be updated.' }, { status: 500 })
  }
}
