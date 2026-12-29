import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { afterResponse } from '@/lib/shared/after-response'
import { firstIssue, outreachGuard, serverError } from '@controller/lib/outreach/guard'
import { DAILY_LIMIT_MAX, GAP_MINUTES_MAX, MAIL_MODES, TEST_ADDRESSES_MAX } from '@controller/lib/outreach/mail/model'
import { sendDue } from '@controller/lib/outreach/mail/send'
import { mailSettingsView, MailSettingsError, saveMailSettings } from '@controller/lib/outreach/mail/settings'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const PatchSchema = z.object({
  mode: z.enum(MAIL_MODES).optional(),
  fromName: z.string().trim().max(80).optional(),
  fromAddress: z.string().trim().max(200).optional(),
  postalAddress: z.string().trim().max(300).optional(),
  testAddresses: z.array(z.string().trim().min(3).max(200)).max(TEST_ADDRESSES_MAX).optional(),
  dailyLimit: z.number().int().min(1).max(DAILY_LIMIT_MAX).optional(),
  gapMinutes: z.number().int().min(1).max(GAP_MINUTES_MAX).optional(),
  goOn: z.literal(true).optional(),
})

// GET → how mails to businesses go out, what live sending still needs, and how many went in the last 24 hours.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json(await mailSettingsView())
  } catch (e) {
    return serverError(e)
  }
}

// PATCH → changes them; goOn lets sending go on after it stopped by itself. 409 { code: 'not_ready', needs } when live sending
// lacks something, 409 { code: 'test_addresses' } when one of those is no address.
export async function PATCH(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const view = await saveMailSettings(parsed.data, admin)
    if (view.mode !== 'draft') await afterResponse(() => sendDue())
    return NextResponse.json(view)
  } catch (e) {
    if (e instanceof MailSettingsError) return NextResponse.json({ error: e.message, code: e.code, needs: e.needs }, { status: e.status })
    return serverError(e)
  }
}
