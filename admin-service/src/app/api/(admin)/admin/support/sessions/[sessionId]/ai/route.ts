import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { listInsights } from '@/lib/support/wa-ai/insights'

export const dynamic = 'force-dynamic'

// What the inbox AI read in this chat (newest insight first) and the chat summary.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:read', { passive: true })
    if (ctx instanceof NextResponse) return ctx
    const insights = await listInsights(sessionId, 20)
    const s = ctx.session
    return NextResponse.json({
      insights,
      summary: s.ai_summary ? { text: s.ai_summary, at: s.ai_summary_at ? new Date(s.ai_summary_at).toISOString() : null } : null,
    })
  } catch (err) {
    console.error('[support] ai insights GET', err)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}
