import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { adminChat, agentRef } from '@/lib/support/http'
import { agentReply } from '@/lib/support/admin'
import { claimInsight, getInsight, updateInsight } from '@/lib/support/wa-ai/insights'

export const dynamic = 'force-dynamic'

const schema = z.object({ action: z.enum(['send', 'dismiss']), text: z.string().trim().max(4000).optional() })

// Send an insight's suggested reply as the agent (optionally edited), or dismiss the card.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string; insightId: string }> }) {
  const { sessionId, insightId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:write')
    if (ctx instanceof NextResponse) return ctx
    const parsed = parseBody(schema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const insight = await getInsight(insightId)
    if (!insight || insight.sessionId !== sessionId) return NextResponse.json({ error: 'Insight not found' }, { status: 404 })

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
