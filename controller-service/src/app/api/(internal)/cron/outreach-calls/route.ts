import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { runDueAgentTasks, runDueJobs } from '@controller/lib/outreach/agent/runtime'
import { runOutreachWorker } from '@controller/lib/outreach/worker'
import { failTimedOutRuns, runDueWorkflows } from '@controller/lib/outreach/workflows/engine'
import { cleanupWorkflowData } from '@controller/lib/outreach/workflows/retention'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

// Platform job: dials the outreach contacts that are due (window, caps, DND, suppression and attempts enforced in
// lib/outreach/worker.ts), settles calls that never reported an end, starts the task-agent jobs that are due (one live
// job per phone, calling window enforced), then runs the agent's own due tasks (follow-up turns and calls it scheduled), then the workflows (list-triggered starts, wake-ups, timeouts), then the hourly workflow data cleanup. Each step is isolated: one failing does not stop the others.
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
  const workflows = await attempt(runDueWorkflows, 'Workflow run')
  const workflowTimeouts = await attempt(() => failTimedOutRuns(), 'Workflow time limits')
  const workflowCleanup = await attempt(() => cleanupWorkflowData(), 'Workflow cleanup')
  if (errors.length) return NextResponse.json({ ...(worker ?? {}), jobs, agent, workflows, workflowTimeouts, workflowCleanup, error: errors[0] }, { status: 500 })
  return NextResponse.json({ ...worker, jobs, agent, workflows, workflowTimeouts, workflowCleanup })
}
