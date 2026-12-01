import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { summarizeSession } from '@/lib/support/wa-ai/summary'
import { aiErrorMessage } from '@/lib/support/wa-ai/errors'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// (Re)write the chat summary.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:write')
    if (ctx instanceof NextResponse) return ctx
    const summary = await summarizeSession(sessionId)
    return NextResponse.json({ summary })
  } catch (err) {
    console.error('[support] ai summary POST', err)
    return NextResponse.json({ error: aiErrorMessage(err) }, { status: 502 })
  }
}
