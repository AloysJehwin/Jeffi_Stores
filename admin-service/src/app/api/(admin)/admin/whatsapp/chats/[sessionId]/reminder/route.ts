import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminChat } from '@/lib/support/http'
import { getSessionDto } from '@/lib/support/sessions'
import { parseBody } from '@/lib/shared/validate'
import { ReminderError, setReminder } from '@/lib/whatsapp/reminders'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const schema = z.object({
  at: z.string().trim().min(1).max(40).nullable(),
  note: z.string().trim().max(300).optional(),
  adminId: z.string().uuid().nullish(),
})

// Remind someone (default: whoever has the chat) about this chat; at null clears the reminder.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  const parsed = parseBody(schema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    await setReminder(sessionId, { at: parsed.data.at, note: parsed.data.note, adminId: parsed.data.adminId ?? null }, { adminId: ctx.admin.adminId })
    const chat = await getSessionDto(sessionId)
    return chat ? NextResponse.json({ chat }) : NextResponse.json({ error: await adminApi('sessionNotFound') }, { status: 404 })
  } catch (err) {
    if (err instanceof ReminderError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[whatsapp] reminder PUT', err)
    return NextResponse.json({ error: 'The reminder could not be saved.' }, { status: 500 })
  }
}
