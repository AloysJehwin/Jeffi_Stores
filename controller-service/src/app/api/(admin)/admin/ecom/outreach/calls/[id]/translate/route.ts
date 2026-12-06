import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard, serverError } from '@controller/lib/outreach/guard'
import { translateCallTranscript } from '@controller/lib/outreach/call-events'
import { UUID_RE } from '@controller/lib/outreach/voice-client'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// GET → { to: 'en', turns: (string|null)[], at }: the transcript's turns in English, one per turn in order (null = that
// turn failed to translate). Cached on the call row until the turn count changes. Platform admin only.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID_RE.test(id)) return NextResponse.json({ error: await controllerApi('invalidCallId') }, { status: 400 })
  try {
    const result = await translateCallTranscript(id)
    if (!result) return NextResponse.json({ error: await controllerApi('callNotFound') }, { status: 404 })
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return serverError(e)
  }
}
