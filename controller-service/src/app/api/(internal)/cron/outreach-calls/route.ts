import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { runDueAgentTasks, runDueJobs } from '@controller/lib/outreach/agent/runtime'
import { runOutreachWorker } from '@controller/lib/outreach/worker'
import { sweepPlacesCache } from '@controller/lib/outreach/places/leads'
import { sweepShops } from '@controller/lib/outreach/shops/store'
import { sweepPreviews } from '@controller/lib/store-preview/store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

// Platform job: dials the outreach contacts that are due (window, caps, DND, suppression and attempts enforced in
// lib/outreach/worker.ts), settles calls that never reported an end, starts the task-agent jobs that are due (one live
// job per phone, calling window enforced), then runs the agent's own due tasks (follow-up turns and calls it scheduled), and
// drops Google Places details past their cache limit (lib/outreach/places/leads.ts), found shops nobody used
// (lib/outreach/shops/store.ts) and store previews nobody took (lib/store-preview/store.ts). Workflows run in their own
// worker (api/internal/workflows/worker). Each step is isolated: one failing does not stop the others.
export async function GET(req: NextRequest) {
  if (!verifyCronRequest(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const errors: string[] = []
  const attempt = async <T>(fn: () => Promise<T>, label: string): Promise<T | null> => {
    try {
      return await fn()
    } catch (e) {
      errors.push((e as Error)?.message || `${label} failed`)
      return null
    }
  }
  const worker = await attempt(runOutreachWorker, 'Outreach run')
  const jobs = await attempt(runDueJobs, 'Job run')
  const agent = await attempt(runDueAgentTasks, 'Agent run')
  const places = await attempt(() => sweepPlacesCache(), 'Places cache sweep')
  const shops = await attempt(sweepShops, 'Shop sweep')
  const storePreviews = await attempt(sweepPreviews, 'Store preview sweep')
  if (errors.length) return NextResponse.json({ ...(worker ?? {}), jobs, agent, places, shops, storePreviews, error: errors[0] }, { status: 500 })
  return NextResponse.json({ ...worker, jobs, agent, places, shops, storePreviews })
}
