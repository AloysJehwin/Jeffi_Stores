import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { runTaskDigest } from '@/lib/tasks/digest'

export const dynamic = 'force-dynamic'

// Hourly: the daily task digest of each admin whose chosen hour (IST) this is.
export async function GET(request: NextRequest) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ ok: true, ...(await runTaskDigest()) })
  } catch (err) {
    console.error('[task-digest]', err)
    return NextResponse.json({ error: 'failed' }, { status: 500 })
  }
}
