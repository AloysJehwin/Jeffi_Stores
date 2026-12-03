import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { runWorker } from '@controller/lib/outreach/workflows/worker'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

// Platform job, every minute: the workflow worker (lib/outreach/workflows/worker.ts). Phases with their own budgets, no new
// work after 45 s; due runs are claimed through advanceRun's lease, so overlapping calls never advance a run twice.
export async function GET(req: NextRequest) {
  if (!verifyCronRequest(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await runWorker())
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message || 'Workflow worker failed' }, { status: 500 })
  }
}
