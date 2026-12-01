import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { hasScope } from '@/lib/auth/scopes'
import { adminChat } from '@/lib/support/http'
import { getInsight } from '@/lib/support/wa-ai/insights'
import { draftQuotation, QuoteDraftError, type QuoteItemInput } from '@/lib/support/wa-ai/quote-draft'

export const dynamic = 'force-dynamic'

const schema = z.object({
  insightId: z.string().uuid().optional(),
  items: z.array(z.object({ productId: z.string().uuid(), variantId: z.string().uuid().nullish(), qty: z.number().positive().max(1_000_000) })).min(1).max(50).optional(),
})

// A DRAFT quotation from what the customer asked for (the insight's best matches, or the items given).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:write')
    if (ctx instanceof NextResponse) return ctx
    if (!hasScope(ctx.admin.role, ctx.admin.scopes, 'quotations:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    const parsed = parseBody(schema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response

    let items: QuoteItemInput[] | undefined = parsed.data.items?.map(i => ({ productId: i.productId, variantId: i.variantId ?? null, qty: i.qty }))
    let insightId: string | null = null
    if (parsed.data.insightId) {
      const insight = await getInsight(parsed.data.insightId)
      if (!insight || insight.sessionId !== sessionId) return NextResponse.json({ error: 'Insight not found' }, { status: 404 })
      insightId = insight.id
      items ??= insight.items.flatMap(it => (it.matches[0] ? [{ productId: it.matches[0].productId, variantId: it.matches[0].variantId, qty: it.qty && it.qty > 0 ? it.qty : 1 }] : []))
    }
    if (!items?.length) return NextResponse.json({ error: 'Pick at least one product for the quotation.' }, { status: 400 })

    const out = await draftQuotation({ session: ctx.session, admin: { adminId: ctx.admin.adminId, role: ctx.admin.role, scopes: ctx.admin.scopes ?? [] }, items, insightId })
    return NextResponse.json(out)
  } catch (err) {
    if (err instanceof QuoteDraftError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[support] ai quote POST', err)
    return NextResponse.json({ error: 'The quotation could not be created.' }, { status: 500 })
  }
}
