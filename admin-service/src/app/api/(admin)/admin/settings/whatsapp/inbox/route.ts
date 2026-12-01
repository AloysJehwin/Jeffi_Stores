import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { saveInboxSettings } from '@/lib/support/inbox-settings'
import { platformOwner } from '../gate'

export const dynamic = 'force-dynamic'

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

const InboxSettingsSchema = z.object({
  autoReply: z.boolean(),
  threshold: z.number().min(0.5).max(0.99),
  hours: z.object({ days: z.array(z.number().int().min(0).max(6)).min(1).max(7), start: z.string().regex(HHMM), end: z.string().regex(HHMM) }).nullable(),
  followUpHours: z.number().int().min(0).max(24 * 14),
})

// The inbox AI settings (auto-reply off by default).
export async function PUT(request: NextRequest) {
  const g = await platformOwner(request, 'settings:write')
  if (g instanceof NextResponse) return g
  const parsed = parseBody(InboxSettingsSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  return NextResponse.json({ settings: await saveInboxSettings(parsed.data) })
}
