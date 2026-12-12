import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { sendMeetingReminders } from '@controller/lib/team-hub'

export const dynamic = 'force-dynamic'

// CRON_JOBS `controller_team_hub_reminders` (every 5 min). Auth: Bearer ${CRON_SECRET}.
export async function POST(request: NextRequest) {
  if (!verifyCronRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return NextResponse.json({ ok: true, ...(await sendMeetingReminders()) })
}
