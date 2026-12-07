import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminChat } from '@/lib/support/http'
import { getSessionDto } from '@/lib/support/sessions'
import { parseBody } from '@/lib/shared/validate'
import { setAiTimer, TimerError } from '@/lib/whatsapp/timers'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const schema = z.object({
  minutes: z.number().int().min(1).max(1440).nullable(),
  until: z.string().trim().min(1).max(40).nullish(),
})

// "Let the AI reply if nobody answers in N minutes" (optionally until a time); minutes null cancels the timer.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const parsed = parseBody(schema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    await setAiTimer(sessionId, { minutes: parsed.data.minutes, until: parsed.data.until ?? null })
    const chat = await getSessionDto(sessionId)
    return chat ? NextResponse.json({ chat }) : NextResponse.json({ error: await adminApi('sessionNotFound') }, { status: 404 })
  } catch (err) {
    if (err instanceof TimerError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[whatsapp] ai-timer PUT', err)
    return NextResponse.json({ error: 'The timer could not be saved.' }, { status: 500 })
  }
}
