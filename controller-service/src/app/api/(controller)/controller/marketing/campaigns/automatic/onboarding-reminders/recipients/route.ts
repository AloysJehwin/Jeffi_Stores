import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { failure, paging } from '@controller/lib/ecom-campaigns/api'
import { listReminderRecipients } from '@controller/lib/onboarding-reminders/stats'

export const dynamic = 'force-dynamic'

// GET ?q&limit&offset → { rows, total }: every reminder sent, newest first.
export async function GET(req: NextRequest) {
  const me = await requireController(req, 'marketing:read')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json(await listReminderRecipients(paging(req)))
  } catch (e) {
    return failure(e, 'onboarding reminder recipients')
  }
}
