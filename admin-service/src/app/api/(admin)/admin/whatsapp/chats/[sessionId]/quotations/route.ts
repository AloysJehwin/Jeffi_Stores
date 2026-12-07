import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { hasScope } from '@/lib/auth/scopes'
import { adminChat, agentRef } from '@/lib/support/http'
import { inboxErrorResponse } from '@/lib/support/inbox/errors'
import { QuoteDraftError } from '@/lib/support/wa-ai/quote-draft'
import { parseBody } from '@/lib/shared/validate'
import { createQuotationFromChat } from '@/lib/whatsapp/quote-from-chat'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const schema = z.object({
  items: z.array(z.object({ productId: z.string().uuid(), variantId: z.string().uuid().nullish(), qty: z.number().positive().max(1_000_000) })).min(1).max(50),
  notes: z.string().trim().max(2000).optional(),
  send: z.boolean(),
})

// Staff confirmed the draft: create the quotation at catalog rates, finalise it and, with send, put its PDF in the chat.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  if (!hasScope(ctx.admin.role, ctx.admin.scopes, 'quotations:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const parsed = parseBody(schema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    const out = await createQuotationFromChat(
      ctx.session,
      { adminId: ctx.admin.adminId, role: ctx.admin.role, scopes: ctx.admin.scopes ?? [] },
      { items: parsed.data.items.map(i => ({ productId: i.productId, variantId: i.variantId ?? null, qty: i.qty })), notes: parsed.data.notes, send: parsed.data.send },
      await agentRef(ctx.admin)
    )
    return NextResponse.json(out)
  } catch (err) {
    if (err instanceof QuoteDraftError) return NextResponse.json({ error: err.message }, { status: err.status })
    const res = inboxErrorResponse(err)
    if (res) return res
    console.error('[whatsapp] quotations POST', err)
    return NextResponse.json({ error: await adminApi('theQuotationCouldNotBeCreated') }, { status: 500 })
  }
}
