import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  lists: vi.fn(),
  execs: vi.fn(),
  events: vi.fn(),
  limits: vi.fn(),
  due: vi.fn(),
  lag: vi.fn(),
  retention: vi.fn(),
  inbox: vi.fn(),
  schedules: vi.fn(),
  google: vi.fn(),
  insights: vi.fn(),
  notify: vi.fn(),
  undelivered: vi.fn(),
}))
vi.mock('@controller/lib/outreach/workflows/engine/cron', () => ({
  startListTriggeredRuns: h.lists,
  startEventTriggeredRuns: h.events,
  failTimedOutRuns: h.limits,
  advanceDueRuns: h.due,
  oldestOverdueSeconds: h.lag,
}))
vi.mock('@controller/lib/outreach/workflows/executions', () => ({ startDueExecutions: h.execs }))
vi.mock('@controller/lib/outreach/workflows/inbox', () => ({ drainInbox: h.inbox }))
vi.mock('@controller/lib/outreach/workflows/schedules', () => ({ fireDueSchedules: h.schedules }))
vi.mock('@controller/lib/outreach/workflows/google-poll', () => ({ pollGoogleTriggers: h.google }))
vi.mock('@controller/lib/outreach/workflows/insights', () => ({ rollupStats: h.insights }))
vi.mock('@controller/lib/outreach/workflows/retention', () => ({ cleanupWorkflowData: h.retention }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: h.notify }))
vi.mock('@controller/lib/outreach/delivery', () => ({ sweepUndelivered: h.undelivered }))

import { LAG_ALERT_SECONDS, WORKER_PHASES, resetWorkerState, runWorker, type WorkerPhase } from '@controller/lib/outreach/workflows/worker'

let t = 0
const clock = () => t

beforeEach(() => {
  vi.clearAllMocks()
  resetWorkerState()
  t = 1_000_000
  h.lists.mockResolvedValue({ started: 0, failed: 0 })
  h.execs.mockResolvedValue({ picked: 0, started: 0, skipped: 0, completed: 0, failed: 0 })
  h.events.mockResolvedValue({ workflows: 0, candidates: 0, started: 0, skipped: 0 })
  h.limits.mockResolvedValue({ failed: 0 })
  h.due.mockResolvedValue({ claimed: 3, advanced: 2, timedOut: 0, failed: 1 })
  h.lag.mockResolvedValue(0)
  h.retention.mockResolvedValue(null)
  h.insights.mockResolvedValue({ days: [], rows: 0, alerts: 0 })
  h.inbox.mockResolvedValue({ delivered: 0, retried: 0, expired: 0 })
  h.schedules.mockResolvedValue({ fired: 0, skipped: 0, failed: 0 })
  h.google.mockResolvedValue({ workflows: 0, started: 0, failed: 0 })
  h.notify.mockResolvedValue(undefined)
  h.undelivered.mockResolvedValue({ reported: 0, undelivered: 0, checked: 0 })
})

describe('WORKER_PHASES', () => {
  it('is an ordered list of { name, everyMs, budgetMs, run }', () => {
    expect(WORKER_PHASES.map(p => p.name)).toEqual(['list-starts', 'executions', 'event-starts', 'run-time-limits', 'inbox', 'undelivered', 'schedules', 'google-polls', 'due-runs', 'insights', 'retention'])
    for (const p of WORKER_PHASES) expect(p).toMatchObject({ name: expect.any(String), everyMs: expect.any(Number), budgetMs: expect.any(Number), run: expect.any(Function) })
  })
})

describe('runWorker', () => {
  it('runs every phase once and reports the due-run counts and lag', async () => {
    h.lag.mockResolvedValue(42)
    const r = await runWorker({ clock })
    expect(Object.values(r.phases).every(p => p.ran)).toBe(true)
    expect(r).toMatchObject({ claimed: 3, advanced: 2, failed: 1, lagSeconds: 42 })
    expect(h.notify).not.toHaveBeenCalled()
  })

  it('keeps the 10-minute and hourly cadences through the last-run stamp', async () => {
    await runWorker({ clock })
    t += 60_000
    const r = await runWorker({ clock })
    expect(r.phases['event-starts']).toEqual({ ran: false, skipped: 'not_due' })
    expect(r.phases['retention']).toEqual({ ran: false, skipped: 'not_due' })
    expect(r.phases['due-runs'].ran).toBe(true)
    t += 10 * 60_000
    expect((await runWorker({ clock })).phases['event-starts'].ran).toBe(true)
    expect(h.events).toHaveBeenCalledTimes(2)
    expect(h.retention).toHaveBeenCalledTimes(1)
    t += 60 * 60_000
    await runWorker({ clock })
    expect(h.retention).toHaveBeenCalledTimes(2)
  })

  it('takes no new phase after 45 s', async () => {
    h.lists.mockImplementation(async () => {
      t += 46_000
      return { started: 0, failed: 0 }
    })
    const r = await runWorker({ clock })
    expect(r.phases['list-starts'].ran).toBe(true)
    expect(r.phases['due-runs']).toEqual({ ran: false, skipped: 'out_of_time' })
    expect(h.due).not.toHaveBeenCalled()
  })

  it('gives a phase a stop() that turns true at its budget', async () => {
    const seen: boolean[] = []
    const slow: WorkerPhase = {
      name: 'slow',
      everyMs: 0,
      budgetMs: 5_000,
      run: async (_now, ctx) => {
        seen.push(ctx.stop())
        t += 5_000
        seen.push(ctx.stop())
        return {}
      },
    }
    await runWorker({ clock, phases: [slow] })
    expect(seen).toEqual([false, true])
  })

  it('isolates a throwing phase and counts it as failed', async () => {
    h.execs.mockRejectedValue(new Error('db down'))
    const r = await runWorker({ clock })
    expect(r.phases['executions']).toMatchObject({ ran: true, error: 'db down' })
    expect(r.phases['due-runs'].ran).toBe(true)
    expect(r.failed).toBe(2)
  })

  it('raises one lag alert over 10 minutes, and none at the limit', async () => {
    h.lag.mockResolvedValue(LAG_ALERT_SECONDS)
    await runWorker({ clock })
    expect(h.notify).not.toHaveBeenCalled()
    h.lag.mockResolvedValue(LAG_ALERT_SECONDS + 1)
    await runWorker({ clock })
    expect(h.notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'workflow_worker_lag', entityType: 'workflow_worker', entityId: 'lag' }))
  })

  it('reports lagSeconds null when the lag query fails, and still answers', async () => {
    h.lag.mockRejectedValue(new Error('x'))
    expect((await runWorker({ clock })).lagSeconds).toBeNull()
  })

  it('checks for undelivered WhatsApp every five minutes, with the phase clock and stop()', async () => {
    await runWorker({ clock })
    expect(h.undelivered).toHaveBeenCalledTimes(1)
    expect(h.undelivered).toHaveBeenCalledWith(new Date(1_000_000), { stop: expect.any(Function) })
    t += 60_000
    expect((await runWorker({ clock })).phases['undelivered']).toEqual({ ran: false, skipped: 'not_due' })
    t += 5 * 60_000
    expect((await runWorker({ clock })).phases['undelivered'].ran).toBe(true)
    expect(h.undelivered).toHaveBeenCalledTimes(2)
  })

  it('a second overlapping call skips the slow-cadence phases the first has started', async () => {
    const [a, b] = await Promise.all([runWorker({ clock }), runWorker({ clock })])
    expect(h.events).toHaveBeenCalledTimes(1)
    expect(h.retention).toHaveBeenCalledTimes(1)
    expect([a.phases['event-starts'].ran, b.phases['event-starts'].ran].sort()).toEqual([false, true])
  })
})
