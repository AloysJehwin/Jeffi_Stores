import { NextRequest, NextResponse } from 'next/server'
import { runContentTranslationJob } from '@/lib/i18n/content/job'
import { verifyCronRequest } from '@/lib/shared/cron-auth'

export const dynamic = 'force-dynamic'

// Per store via the cron fan-out (tenantScope ai:storefront): queues changed and backfilled content, then
// translates a bounded batch through the AI gateway on the store's wallet.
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
