import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { runTaskReminders } from '@/lib/tasks/reminders'

export const dynamic = 'force-dynamic'

// Every 5 minutes: due "remind me" rows, and the due-today / due-tomorrow notice to each assignee.
export async function GET(request: NextRequest) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ ok: true, ...(await runTaskReminders()) })
  } catch (err) {
    console.error('[task-reminders]', err)
    return NextResponse.json({ error: 'failed' }, { status: 500 })
  }
}
