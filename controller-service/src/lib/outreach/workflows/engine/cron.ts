import { outreachPool } from '../../db'
import { triggersOfType } from '../graph'
import { isKeepWaiting, isReWait } from '../nodes/types'
import { logRunEvent } from '../run-log'
import { subjectInput } from '../inputs'
import { upsertRecipient } from '../recipient'
import { jobsAwaited, startRun, toRun } from '../runs'
import { toWorkflow } from '../store'
import { EVENT_INPUTS, EVENT_POLL } from '../trigger-inputs'
import type { WorkflowGraph, WorkflowNode, WorkflowRowFull } from '../types'
import { advanceRun } from './drive'
import { resumeFor } from './events'
import { claim, finish, log } from './state'

const TICK_LIMIT = 200
const PER_WORKFLOW_EVENTS = 100
const INLINE_START = 25
const LOOKBACK_MIN = 180
const TIMEOUT_BATCH = 50

// ---- the cron ----

interface ActiveWorkflow {
  wf: WorkflowRowFull
  graph: WorkflowGraph
  trigger: WorkflowNode
}

const ROW_COLUMNS = ['phone', 'business_name', 'owner_name', 'category', 'city', 'address', 'source', 'language'] as const

/** A list row as an input item: its columns and extra, then each `mapping` input name pointing at a column (identity when none). */
export function listRowInput(row: Record<string, unknown>, mapping: unknown): Record<string, unknown> {
  const extra = row.extra && typeof row.extra === 'object' && !Array.isArray(row.extra) ? (row.extra as Record<string, unknown>) : {}
  const base: Record<string, unknown> = { ...extra }
  for (const k of ROW_COLUMNS) if (row[k] != null && row[k] !== '') base[k] = row[k]
  const out = { ...base }
  if (mapping && typeof mapping === 'object') for (const [name, col] of Object.entries(mapping as Record<string, unknown>)) if (typeof col === 'string' && base[col] != null) out[name] = base[col]
  return out
}

async function activeWorkflows(type: string): Promise<ActiveWorkflow[]> {
  const r = await outreachPool().query(
    `SELECT w.*, v.graph AS version_graph, v.id AS version_row_id FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id
      WHERE w.scope = 'outreach' AND w.status = 'active' AND w.archived_at IS NULL`
  )
  const out: ActiveWorkflow[] = []
  for (const row of r.rows ?? []) {
    const graph = row.version_graph as WorkflowGraph
    for (const trigger of triggersOfType(graph, type)) out.push({ wf: toWorkflow(row), graph, trigger })
  }
  return out
}

export interface DueWorkflows {
  listStarted: number
  resumed: number
  timedOut: number
  failed: number
}

export interface DueRunsResult {
  claimed: number
  advanced: number
  timedOut: number
  failed: number
}

const BATCH = 50
const CONCURRENCY = 5

/** Runs `fn` over `items`, at most `limit` at once; `stop` is checked before each item is taken. */
export async function mapLimit<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>, stop: () => boolean = () => false): Promise<void> {
  let next = 0
  const lane = async () => {
    while (next < items.length && !stop()) await fn(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane))
}

/** Runs for contacts new on the lists of active list-triggered workflows; at most `limit` starts. */
export async function startListTriggeredRuns(limit: number = TICK_LIMIT, stop: () => boolean = () => false): Promise<{ started: number; failed: number }> {
  const sum = { started: 0, failed: 0 }
  let budget = limit
  const pool = outreachPool()
  try {
    for (const { wf, graph, trigger } of await activeWorkflows('trigger.list')) {
      const listId = String(trigger.config?.listId ?? '')
      if (!listId || budget <= 0 || stop()) continue
      const rows = await pool.query(
        `SELECT c.id, c.phone, c.business_name, c.owner_name, c.category, c.city, c.address, c.source, c.language, c.extra FROM outreach_contacts c
          WHERE c.list_id = $1 AND c.opted_out_at IS NULL AND c.status NOT IN ('opted_out', 'suppressed')
            AND NOT EXISTS (SELECT 1 FROM workflow_runs r WHERE r.workflow_id = $2 AND r.source_ref = 'list:' || $1::text || ':' || c.id::text)
          ORDER BY c.created_at LIMIT $3`,
        [listId, wf.id, Math.min(budget, 50)]
      )
      const subject = subjectInput(graph)
      for (const row of (rows.rows ?? []) as Record<string, unknown>[]) {
        if (stop()) break
        const data = listRowInput(row, trigger.config?.mapping)
        const phone = String((subject ? data[subject] : null) ?? row.phone ?? '')
        const r = await startRun({ workflowId: wf.id, startNodeId: trigger.id, subject: { type: 'phone', phone }, source: 'list', sourceRef: `list:${listId}:${row.id}`, triggerData: data, advance: false })
        budget--
        if ('run' in r) sum.started++
      }
    }
  } catch (e) {
    log('list triggers failed', e)
    sum.failed++
  }
  return sum
}

async function advanceDueRow(row: any, sum: DueRunsResult): Promise<void> {
  try {
    if (row.wait) {
      const res = await resumeFor(toRun(row), 'timeout').catch(() => null)
      sum.timedOut++
      if (!res || isKeepWaiting(res)) return
      await logRunEvent(row.id, row.workflow_id, { level: 'warn', kind: 'wait', message: `Timed out waiting for ${row.wait?.event ?? 'an event'}`, data: { port: isReWait(res) ? null : res.port }, nodeId: row.wait?.nodeId ?? null }).catch(() => {})
      if (await advanceRun(row.id, res, row.wait?.nodeId ?? null)) sum.advanced++
    } else if (await advanceRun(row.id)) sum.advanced++
  } catch (e) {
    sum.failed++
    log(`run ${row.id} failed in the tick`, e)
  }
}

/**
 * Every run whose wake time has passed (a delay ends, a wait times out, a retry or a held run is due) or that is stuck
 * running with a lapsed lease, oldest first, 5 at a time. advanceRun's lease decides who advances a run, so overlapping
 * callers never double-advance. Takes batches until none is due, `max` runs are taken or `stop()` says so. `testOnly`
 * takes test runs only (the local tick, local-tick.ts).
 */
export async function advanceDueRuns(now: Date = new Date(), o: { max?: number; concurrency?: number; stop?: () => boolean; testOnly?: boolean } = {}): Promise<DueRunsResult> {
  const sum: DueRunsResult = { claimed: 0, advanced: 0, timedOut: 0, failed: 0 }
  const stop = o.stop ?? (() => false)
  const max = o.max ?? Infinity
  const seen: string[] = []
  try {
    while (!stop() && sum.claimed < max) {
      const due = await outreachPool().query(
        `SELECT * FROM workflow_runs
          WHERE status IN ('running', 'waiting') AND (lease_until IS NULL OR lease_until < $1) AND id <> ALL($3::uuid[])
            AND ((wake_at IS NOT NULL AND wake_at <= $1) OR (status = 'running' AND wake_at IS NULL))${o.testOnly ? ' AND is_test' : ''}
          ORDER BY COALESCE(wake_at, updated_at) LIMIT $2`,
        [now, Math.min(BATCH, max - sum.claimed), [...seen]]
      )
      const rows = (due.rows ?? []) as any[]
      if (!rows.length) break
      for (const r of rows) seen.push(r.id)
      sum.claimed += rows.length
      await mapLimit(rows, o.concurrency ?? CONCURRENCY, row => advanceDueRow(row, sum), stop)
      if (rows.length < BATCH) break
    }
  } catch (e) {
    log('due runs failed', e)
    sum.failed++
  }
  return sum
}

/** Seconds the oldest overdue, unleased run has waited past its wake time; 0 when none is overdue. */
export async function oldestOverdueSeconds(now: Date = new Date()): Promise<number> {
  const r = await outreachPool().query(
    `SELECT EXTRACT(EPOCH FROM ($1::timestamptz - MIN(wake_at))) AS lag FROM workflow_runs
      WHERE status IN ('running', 'waiting') AND wake_at IS NOT NULL AND wake_at <= $1 AND (lease_until IS NULL OR lease_until < $1)`,
    [now]
  )
  return Math.max(0, Math.round(Number(r.rows?.[0]?.lag ?? 0)))
}

/** The old combined step, kept for callers outside the cron; the worker runs the two halves as phases. */
export async function runDueWorkflows(now: Date = new Date()): Promise<DueWorkflows> {
  const list = await startListTriggeredRuns()
  const due = await advanceDueRuns(now, { max: TICK_LIMIT })
  return { listStarted: list.started, resumed: due.advanced, timedOut: due.timedOut, failed: list.failed + due.failed }
}

/**
 * Fails open runs older than their workflow's run time limit (settings.runTimeoutMinutes) with run_timeout, and stops the
 * agent jobs one waits on. One with a call on (its own, or its person's) is left until that has ended, so what the call settles
 * still counts. The workflow worker calls it each call. Never throws.
 */
export async function failTimedOutRuns(now: Date = new Date()): Promise<{ failed: number }> {
  let failed = 0
  try {
    const r = await outreachPool().query(
      `SELECT r.id FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id
        WHERE r.status IN ('running', 'waiting') AND (r.lease_until IS NULL OR r.lease_until < $1)
          AND jsonb_typeof(w.settings->'runTimeoutMinutes') = 'number'
          AND r.started_at < $1::timestamptz - make_interval(mins => (w.settings->>'runTimeoutMinutes')::int)
          AND NOT EXISTS (SELECT 1 FROM outreach_calls c WHERE c.ended_at IS NULL AND (c.workflow_run_id = r.id OR c.contact_id::text = r.subject_id))
        ORDER BY r.started_at LIMIT ${TIMEOUT_BATCH}`,
      [now]
    )
    for (const { id } of (r.rows ?? []) as { id: string }[]) {
      const run = await claim(id, now)
      if (!run) continue
      const jobs = await jobsAwaited(run, run.wait, { calls: true })
      await finish(run, 'failed', { error: 'run_timeout' })
      failed++
      if (jobs.length) {
        const { cancelJob } = await import('../../agent/jobs')
        for (const jobId of jobs) await cancelJob(jobId, 'workflow', 'run_timeout').catch(() => {})
      }
    }
  } catch (e) {
    log('run time limits failed', e)
  }
  return { failed }
}

export interface EventStarts {
  workflows: number
  candidates: number
  started: number
  skipped: number
}

/**
 * The worker's store-event phase: for each active store-event workflow, the same poll the task agents use. The run's
 * sourceRef is <event>:<order or checkout>, so one occurrence never starts twice.
 */
export async function startEventTriggeredRuns(now: Date = new Date()): Promise<EventStarts> {
  const sum: EventStarts = { workflows: 0, candidates: 0, started: 0, skipped: 0 }
  const { findTriggerCandidates } = await import('../../agent/store/triggers')
  for (const { wf, trigger } of await activeWorkflows('trigger.event')) {
    const event = String(trigger.config?.event ?? '')
    const poll = EVENT_POLL[event]
    if (!poll) continue
    sum.workflows++
    try {
      const found = await findTriggerCandidates({ event: poll.event, delayMinutes: 0, lookbackMinutes: LOOKBACK_MIN, dedupe: null, when: poll.when }, EVENT_INPUTS, now)
      sum.candidates += found.length
      const refs = found.map(c => `${event}:${c.sourceRef}`)
      const known = new Set<string>(
        refs.length ? ((await outreachPool().query(`SELECT source_ref FROM workflow_runs WHERE workflow_id = $1 AND source_ref = ANY($2::text[])`, [wf.id, refs])).rows ?? []).map((r: { source_ref: string }) => r.source_ref) : []
      )
      for (const c of found.filter(c => !known.has(`${event}:${c.sourceRef}`)).slice(0, PER_WORKFLOW_EVENTS)) {
        const { phone, first_name, ...data } = c.inputs
        const contact = await upsertRecipient(String(phone ?? ''), { kind: 'shopper', display: { name: typeof first_name === 'string' ? first_name : null } })
        // phone and name are inputs of the event too (trigger-inputs.ts), as a test run supplies them.
        const triggerData = { ...data, phone: contact.phone ?? String(phone ?? ''), name: typeof first_name === 'string' ? first_name : '' }
        const r = await startRun({ workflowId: wf.id, startNodeId: trigger.id, subject: { type: 'contact', id: contact.id }, source: 'event', sourceRef: `${event}:${c.sourceRef}`, triggerData, advance: sum.started < INLINE_START })
        if ('run' in r) sum.started++
        else sum.skipped++
      }
    } catch (e) {
      log(`event poll of ${wf.slug} failed`, e)
    }
  }
  return sum
}
