import { advanceDueRuns, failTimedOutRuns, oldestOverdueSeconds, startEventTriggeredRuns, startListTriggeredRuns } from './engine/cron'
import { startDueExecutions } from './executions'
import { drainInbox } from './inbox'
import { rollupStats } from './insights'
import { cleanupWorkflowData } from './retention'
import { fireDueSchedules } from './schedules'

// The workflow worker: one call (api/internal/workflows/worker, every minute) works through WORKER_PHASES in order, each
// with its own budget, and takes no new work after STOP_MS. Whatever it leaves keeps its lease or its wake time and is
// picked up by the next call.

export const STOP_MS = 45_000
export const LAG_ALERT_SECONDS = 600
const HARD_GRACE_MS = 5_000

export interface PhaseCtx {
  /** Clock time (ms) after which the phase should take no more work. */
  deadline: number
  stop(): boolean
}

export interface WorkerPhase {
  name: string
  /** Minimum gap between two runs of the phase; 0 runs it on every call. */
  everyMs: number
  budgetMs: number
  run(now: Date, ctx: PhaseCtx): Promise<unknown>
}

/** Ordered; a package adds its phase with one entry (event inbox, schedules, stats rollup). */
export const WORKER_PHASES: WorkerPhase[] = [
  { name: 'list-starts', everyMs: 0, budgetMs: 8_000, run: async (_now, ctx) => startListTriggeredRuns(200, ctx.stop) },
  { name: 'executions', everyMs: 0, budgetMs: 8_000, run: async (now, ctx) => startDueExecutions(now, { stop: ctx.stop }) },
  { name: 'event-starts', everyMs: 10 * 60_000, budgetMs: 10_000, run: async now => startEventTriggeredRuns(now) },
  { name: 'run-time-limits', everyMs: 0, budgetMs: 5_000, run: async now => failTimedOutRuns(now) },
  { name: 'inbox', everyMs: 0, budgetMs: 10_000, run: async (now, ctx) => drainInbox(now, Math.max(0, Math.min(10_000, ctx.deadline - Date.now()))) },
  // A WhatsApp failure only messaging-service heard of, or one still showing only "sent" an hour on, tells its waiting step.
  { name: 'undelivered', everyMs: 5 * 60_000, budgetMs: 5_000, run: async (now, ctx) => (await import('../delivery')).sweepUndelivered(now, { stop: ctx.stop }) },
  { name: 'schedules', everyMs: 0, budgetMs: 10_000, run: async (now, ctx) => fireDueSchedules(now, ctx) },
  // Gmail and Calendar triggers poll; google-poll.ts is loaded only when the phase runs.
  { name: 'google-polls', everyMs: 5 * 60_000, budgetMs: 20_000, run: async (now, ctx) => (await import('./google-poll')).pollGoogleTriggers(now, ctx) },
  { name: 'due-runs', everyMs: 0, budgetMs: 40_000, run: async (now, ctx) => advanceDueRuns(now, { stop: ctx.stop }) },
  { name: 'insights', everyMs: 60 * 60_000, budgetMs: 15_000, run: async now => rollupStats(now) },
  { name: 'retention', everyMs: 60 * 60_000, budgetMs: 5_000, run: async now => cleanupWorkflowData({ now }) },
]

export interface PhaseReport {
  ran: boolean
  skipped?: 'not_due' | 'out_of_time'
  ms?: number
  timedOut?: boolean
  error?: string
  result?: unknown
}

export interface WorkerReport {
  claimed: number
  advanced: number
  failed: number
  lagSeconds: number | null
  phases: Record<string, PhaseReport>
}

// When each phase last started in this process; set before it runs so an overlapping call skips a slow-cadence phase.
const lastStart = new Map<string, number>()

export function resetWorkerState() {
  lastStart.clear()
}

const count = (v: unknown, key: string) => (v && typeof v === 'object' && typeof (v as Record<string, unknown>)[key] === 'number' ? ((v as Record<string, number>)[key] as number) : 0)

async function runPhase(phase: WorkerPhase, now: Date, clock: () => number, stopAt: number): Promise<PhaseReport> {
  const t0 = clock()
  const deadline = Math.min(t0 + phase.budgetMs, stopAt)
  const ctx: PhaseCtx = { deadline, stop: () => clock() >= deadline }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // The phase stops itself at its deadline; the race only keeps a stuck one from holding the whole call.
    const result = await Promise.race([
      phase.run(now, ctx),
      new Promise<typeof TIMED_OUT>(res => {
        timer = setTimeout(() => res(TIMED_OUT), Math.max(1_000, deadline - t0) + HARD_GRACE_MS)
      }),
    ])
    if (result === TIMED_OUT) return { ran: true, ms: clock() - t0, timedOut: true }
    return { ran: true, ms: clock() - t0, result }
  } catch (e) {
    return { ran: true, ms: clock() - t0, error: (e as Error)?.message || `${phase.name} failed` }
  } finally {
    if (timer) clearTimeout(timer)
  }
}
const TIMED_OUT = Symbol('timed_out')

/** One bell alert while the oldest overdue run is more than 10 minutes late; createAdminNotification dedupes on the unread one. */
async function raiseLagAlert(lagSeconds: number) {
  try {
    const { createAdminNotification } = await import('@/lib/shared/admin-notify')
    await createAdminNotification({
      type: 'workflow_worker_lag',
      category: 'support',
      title: 'Workflow runs are running late',
      message: `The oldest overdue run has waited ${Math.round(lagSeconds / 60)} minutes past its wake time.`,
      link: '/workflows',
      entityType: 'workflow_worker',
      entityId: 'lag',
      severity: 'warning',
    })
  } catch {
    /* an alert never fails the worker */
  }
}

export async function runWorker(o: { clock?: () => number; phases?: WorkerPhase[]; stopMs?: number } = {}): Promise<WorkerReport> {
  const clock = o.clock ?? Date.now
  const t0 = clock()
  const stopAt = t0 + (o.stopMs ?? STOP_MS)
  const report: WorkerReport = { claimed: 0, advanced: 0, failed: 0, lagSeconds: null, phases: {} }
  for (const phase of o.phases ?? WORKER_PHASES) {
    const at = clock()
    if (at >= stopAt) {
      report.phases[phase.name] = { ran: false, skipped: 'out_of_time' }
      continue
    }
    const last = lastStart.get(phase.name)
    if (phase.everyMs > 0 && last !== undefined && at - last < phase.everyMs) {
      report.phases[phase.name] = { ran: false, skipped: 'not_due' }
      continue
    }
    lastStart.set(phase.name, at)
    const r = await runPhase(phase, new Date(t0), clock, stopAt)
    report.phases[phase.name] = r
    report.claimed += count(r.result, 'claimed')
    report.advanced += count(r.result, 'advanced')
    report.failed += count(r.result, 'failed') + (r.error || r.timedOut ? 1 : 0)
  }
  try {
    report.lagSeconds = await oldestOverdueSeconds(new Date(clock()))
    if (report.lagSeconds > LAG_ALERT_SECONDS) await raiseLagAlert(report.lagSeconds)
  } catch {
    report.lagSeconds = null
  }
  return report
}
