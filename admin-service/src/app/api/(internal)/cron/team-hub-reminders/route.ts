import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { sendMeetingReminders } from '@/lib/team-hub/reminders'

export const dynamic = 'force-dynamic'

// Emails attendees about 15 minutes before a meeting starts, once each.
export async function GET(request: NextRequest) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ ok: true, ...(await sendMeetingReminders()) })
  } catch (err) {
    console.error('[team-hub-reminders]', err)
    return NextResponse.json({ error: 'failed' }, { status: 500 })
  }
}
