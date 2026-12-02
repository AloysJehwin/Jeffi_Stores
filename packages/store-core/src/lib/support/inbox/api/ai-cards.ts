import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { hasScope } from '@/lib/auth/scopes'
import { confirmUpgUtr, UpiConfirmError } from '@/lib/payments/upi/settle'
import { agentRef } from '../../http'
import { agentReply } from '../../admin'
import { claimInsight, getInsight, updateInsight } from '../../wa-ai/insights'
import { draftQuotation, QuoteDraftError, type QuoteItemInput } from '../../wa-ai/quote-draft'
import type { ChatCtx } from './ctx'

// Post-gate bodies of the AI cards' actions (quotation draft, payment proof, send or dismiss), shared by Support and the WhatsApp page.

const quoteSchema = z.object({
  insightId: z.string().uuid().optional(),
  items: z.array(z.object({ productId: z.string().uuid(), variantId: z.string().uuid().nullish(), qty: z.number().positive().max(1_000_000) })).min(1).max(50).optional(),
})

// A DRAFT quotation from what the customer asked for (the insight's best matches, or the items given).
export async function draftChatQuotation(request: NextRequest, ctx: ChatCtx) {
  try {
    if (!hasScope(ctx.admin.role, ctx.admin.scopes, 'quotations:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    const parsed = parseBody(quoteSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response

    let items: QuoteItemInput[] | undefined = parsed.data.items?.map(i => ({ productId: i.productId, variantId: i.variantId ?? null, qty: i.qty }))
    let insightId: string | null = null
    if (parsed.data.insightId) {
      const insight = await getInsight(parsed.data.insightId)
      if (!insight || insight.sessionId !== ctx.session.id) return NextResponse.json({ error: 'Insight not found' }, { status: 404 })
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

const paymentSchema = z.object({ insightId: z.string().uuid() })

// Put the UTR read from a payment screenshot on the order's UPI payment so it waits on the confirmation card for
// approval. Never approves: a person decides there.
export async function confirmChatPayment(request: NextRequest, ctx: ChatCtx) {
  try {
    if (!hasScope(ctx.admin.role, ctx.admin.scopes, 'financial:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    const parsed = parseBody(paymentSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const insight = await getInsight(parsed.data.insightId)
    if (!insight || insight.sessionId !== ctx.session.id) return NextResponse.json({ error: 'Insight not found' }, { status: 404 })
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

const insightSchema = z.object({ action: z.enum(['send', 'dismiss']), text: z.string().trim().max(4000).optional() })

// Send an insight's suggested reply as the agent (optionally edited), or dismiss the card.
export async function actOnInsight(request: NextRequest, ctx: ChatCtx, insightId: string) {
  try {
    const parsed = parseBody(insightSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const insight = await getInsight(insightId)
    if (!insight || insight.sessionId !== ctx.session.id) return NextResponse.json({ error: 'Insight not found' }, { status: 404 })

    if (parsed.data.action === 'dismiss') {
      return NextResponse.json({ insight: (await updateInsight(insightId, { status: 'dismissed' })) ?? insight })
    }
    if (ctx.session.status !== 'open') return NextResponse.json({ error: 'This chat is closed' }, { status: 409 })
    const text = (parsed.data.text || insight.reply || '').trim()
    if (!text) return NextResponse.json({ error: 'There is no reply to send' }, { status: 400 })
    if (insight.status === 'sent' || insight.status === 'auto') return NextResponse.json({ error: 'This reply was already sent' }, { status: 409 })
    // Claim before sending so a double click sends once.
    const claimed = await claimInsight(insightId, ['ready', 'failed', 'pending', 'dismissed'], 'sent')
    if (!claimed) return NextResponse.json({ error: 'This reply was already sent' }, { status: 409 })
    try {
      const message = await agentReply(ctx.session, await agentRef(ctx.admin), { text, attachments: [] })
      return NextResponse.json({ insight: claimed, message })
    } catch (err) {
      await updateInsight(insightId, { status: insight.status })
      throw err
    }
  } catch (err) {
    console.error('[support] ai insight POST', err)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}
