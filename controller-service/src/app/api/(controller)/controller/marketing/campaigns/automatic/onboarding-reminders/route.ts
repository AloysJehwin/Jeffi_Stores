import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { body, failure } from '@controller/lib/ecom-campaigns/api'
import { ONBOARDING_REMINDERS, isAutomationOn, setAutomation } from '@controller/lib/onboarding-reminders/automation'
import { reminderCounts } from '@controller/lib/onboarding-reminders/stats'

export const dynamic = 'force-dynamic'

// GET → { enabled, last30, total }: the switch and the reminder counts (last 30 days, and since the start).
// POST { enabled } → { enabled }: pause or resume the hourly job.
export async function GET(req: NextRequest) {
  const me = await requireController(req, 'marketing:read')
  if (me instanceof NextResponse) return me
  try {
    const [enabled, last30, total] = await Promise.all([isAutomationOn(ONBOARDING_REMINDERS), reminderCounts(30), reminderCounts(null)])
    return NextResponse.json({ enabled, last30, total })
  } catch (e) {
    return failure(e, 'onboarding reminders')
  }
}

export async function POST(req: NextRequest) {
  const me = await requireController(req, 'marketing:write')
  if (me instanceof NextResponse) return me
  try {
    const { enabled } = await body(req)
    if (typeof enabled !== 'boolean') return NextResponse.json({ error: 'enabled must be true or false' }, { status: 400 })
    await setAutomation(ONBOARDING_REMINDERS, enabled, me.email)
    return NextResponse.json({ enabled })
  } catch (e) {
    return failure(e, 'onboarding reminders switch')
  }
}
