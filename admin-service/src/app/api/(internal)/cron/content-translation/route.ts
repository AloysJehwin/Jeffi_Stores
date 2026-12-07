import { NextRequest, NextResponse } from 'next/server'
import { runContentTranslationJob } from '@/lib/i18n/content/job'
import { verifyCronRequest } from '@/lib/shared/cron-auth'

export const dynamic = 'force-dynamic'

// Per store via the cron fan-out: marks changed content out of date, queues a running backfill, then finishes a
// bounded batch of what was asked for through the AI gateway. Every store: the free engine needs no AI plan.
export async function GET(request: NextRequest) {
  if (!verifyCronRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const result = await runContentTranslationJob()
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Content translation failed' }, { status: 500 })
  }
}
