import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { queryOne } from '@/lib/shared/db'
import { adminChat } from '@/lib/support/http'
import { analyzeMessage } from '@/lib/support/wa-ai/analyze'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const schema = z.object({ messageId: z.string().uuid().optional() })

// Read a customer message now (default: the latest one), e.g. to retry a failed reading.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:write')
    if (ctx instanceof NextResponse) return ctx
    const parsed = parseBody(schema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const messageId =
      parsed.data.messageId ??
      (await queryOne<{ id: string }>(`SELECT id::text FROM support_messages WHERE session_id = $1 AND sender = 'customer' ORDER BY created_at DESC, id DESC LIMIT 1`, [sessionId]))?.id
    if (!messageId) return NextResponse.json({ error: 'There is no customer message to read yet' }, { status: 404 })
    const insight = await analyzeMessage(sessionId, messageId)
    if (!insight) return NextResponse.json({ error: 'Message not found' }, { status: 404 })
    return NextResponse.json({ insight })
  } catch (err) {
    console.error('[support] ai analyze POST', err)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}
