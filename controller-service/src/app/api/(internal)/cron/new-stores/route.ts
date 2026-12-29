import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { runNewStores } from '@controller/lib/marketing/new-stores/run'

export const dynamic = 'force-dynamic'

// Hourly (CRON_JOBS new_stores): looks for the first own product of each live store, keeps the day's numbers from 20:00
// India time on, and sends the evening mail when it is switched on.
export async function POST(req: NextRequest) {
  if (!verifyCronRequest(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const run = await runNewStores()
  return NextResponse.json(run, { status: run.mail.failed ? 500 : 200 })
}
