import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { refreshActivity } from '@controller/lib/team-access/activity/refresh'

export const dynamic = 'force-dynamic'

// CRON_JOBS `team_activity` (every 30 minutes): pulls member activity from GitHub, Azure and AWS into the cache.
export async function POST(request: NextRequest) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ ok: true, ...(await refreshActivity()) })
}
