import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { runOnboardingReminders } from '@controller/lib/onboarding-reminders/run'

export const dynamic = 'force-dynamic'

// Hourly (CRON_JOBS onboarding_reminders): the "finish setting up your store" email to owners who stopped part-way
// through onboarding. Sends only 9:00 to 20:00 IST, at most 200 a run; a failed send answers 500 so the run shows as
// failed on the cron status page.
export async function POST(req: NextRequest) {
  if (!verifyCronRequest(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const run = await runOnboardingReminders()
  return NextResponse.json(run, { status: run.failed ? 500 : 200 })
}
