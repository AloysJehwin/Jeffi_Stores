import { NextRequest, NextResponse } from 'next/server'
import { isCronJobId } from '@/lib/shared/cron-jobs'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { lastCronRuns, recordCronRun } from '@/lib/shared/cron-record'

export const dynamic = 'force-dynamic'

function refused(request: NextRequest): NextResponse | null {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  return verifyCronRequest(request) ? null : NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}

/** When each job last ran, for the cron runner (infra/deploy/cron-runner.mjs). */
export async function GET(request: NextRequest) {
  return refused(request) ?? NextResponse.json({ runs: await lastCronRuns() })
}

export async function POST(request: NextRequest) {
  const no = refused(request)
  if (no) return no

  const body = await request.json()
  const { jobId, ok, errorMsg, detail } = body
  if (!isCronJobId(jobId)) return NextResponse.json({ error: 'Invalid jobId' }, { status: 400 })

  const run = await recordCronRun(jobId, !!ok, errorMsg, detail)
  return NextResponse.json({ ok: true, failed: !run.ok, error: run.error })
}
