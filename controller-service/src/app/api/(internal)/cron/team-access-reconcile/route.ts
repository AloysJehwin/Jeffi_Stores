import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { reconcileAll } from '@controller/lib/team-access/provisioning/reconcile'

export const dynamic = 'force-dynamic'

// CRON_JOBS `team_access_reconcile` (every 15 min): every member's GitHub, Azure and AWS access in line with their role,
// failed steps retried with backoff. Systems in dry run only plan.
export async function POST(request: NextRequest) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const summary = await reconcileAll('cron')
  if (summary.failed) console.warn('[team-access-reconcile] failed steps', summary.failed)
  return NextResponse.json({ ok: true, ...summary })
}
