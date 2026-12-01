import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { queryOne } from '@/lib/shared/db'
import { analyzeMessage } from '../../wa-ai/analyze'
import { aiErrorMessage } from '../../wa-ai/errors'
import { listInsights } from '../../wa-ai/insights'
import { summarizeSession } from '../../wa-ai/summary'
import type { ChatCtx } from './ctx'

// Post-gate bodies of the inbox AI routes, shared by Support and the WhatsApp page.

// What the inbox AI read in this chat (newest insight first) and the chat summary.
export async function chatInsights({ session: s }: ChatCtx) {
  try {
    const insights = await listInsights(s.id, 20)
    return NextResponse.json({
      insights,
      summary: s.ai_summary ? { text: s.ai_summary, at: s.ai_summary_at ? new Date(s.ai_summary_at).toISOString() : null } : null,
    })
  } catch (err) {
    console.error('[support] ai insights GET', err)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}

const analyzeSchema = z.object({ messageId: z.string().uuid().optional() })

// Read a customer message now (default: the latest one), e.g. to retry a failed reading.
export async function analyzeChatMessage(request: NextRequest, { session }: ChatCtx) {
  try {
    const parsed = parseBody(analyzeSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const messageId =
      parsed.data.messageId ??
      (await queryOne<{ id: string }>(`SELECT id::text FROM support_messages WHERE session_id = $1 AND sender = 'customer' ORDER BY created_at DESC, id DESC LIMIT 1`, [session.id]))?.id
    if (!messageId) return NextResponse.json({ error: 'There is no customer message to read yet' }, { status: 404 })
    const insight = await analyzeMessage(session.id, messageId)
    if (!insight) return NextResponse.json({ error: 'Message not found' }, { status: 404 })
    return NextResponse.json({ insight })
  } catch (err) {
    console.error('[support] ai analyze POST', err)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}

// (Re)write the chat summary.
export async function summarizeChat({ session }: ChatCtx) {
  try {
    const summary = await summarizeSession(session.id)
    return NextResponse.json({ summary })
  } catch (err) {
    console.error('[support] ai summary POST', err)
    return NextResponse.json({ error: aiErrorMessage(err) }, { status: 502 })
  }
}

