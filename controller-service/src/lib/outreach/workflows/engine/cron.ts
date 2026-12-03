import { outreachPool } from '../../db'
import { triggerNode } from '../graph'
import { isKeepWaiting } from '../nodes/types'
import { logRunEvent } from '../run-log'
import { startRun, toRun, upsertWorkflowContact } from '../runs'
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

async function activeWorkflows(type: string): Promise<ActiveWorkflow[]> {
  const r = await outreachPool().query(
    `SELECT w.*, v.graph AS version_graph, v.id AS version_row_id FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id
      WHERE w.scope = 'outreach' AND w.status = 'active' AND w.archived_at IS NULL`
  )
  const out: ActiveWorkflow[] = []
  for (const row of r.rows ?? []) {
    const graph = row.version_graph as WorkflowGraph
    const trigger = triggerNode(graph)
    if (trigger?.type === type) out.push({ wf: toWorkflow(row), graph, trigger })
  }
  return out
}

export interface DueWorkflows {
  listStarted: number
  resumed: number
  timedOut: number
  failed: number
}

/**
 * The outreach cron's workflow step: runs for contacts new on the lists of active list-triggered workflows, then every
 * run whose wake time has passed (a delay ends, a wait times out, a retry or a held run is due) or that is stuck running
 * with a lapsed lease. Bounded to 200 runs a tick.
 */
export async function runDueWorkflows(now: Date = new Date()): Promise<DueWorkflows> {
  const sum: DueWorkflows = { listStarted: 0, resumed: 0, timedOut: 0, failed: 0 }
  let budget = TICK_LIMIT
  const pool = outreachPool()
  try {
    for (const { wf, trigger } of await activeWorkflows('trigger.list')) {
      const listId = String(trigger.config?.listId ?? '')
      if (!listId || budget <= 0) continue
      const rows = await pool.query(
        `SELECT c.id FROM outreach_contacts c
          WHERE c.list_id = $1 AND c.kind = $4 AND c.opted_out_at IS NULL AND c.status NOT IN ('opted_out', 'suppressed')
            AND NOT EXISTS (SELECT 1 FROM workflow_runs r WHERE r.workflow_id = $2 AND r.source_ref = 'list:' || $1::text || ':' || c.id::text)
          ORDER BY c.created_at LIMIT $3`,
        [listId, wf.id, Math.min(budget, 50), wf.audience ?? 'lead']
      )
      for (const { id } of (rows.rows ?? []) as { id: string }[]) {
        const r = await startRun({ workflowId: wf.id, subject: { type: 'contact', id }, source: 'list', sourceRef: `list:${listId}:${id}`, triggerData: { listId }, advance: false })
        budget--
        if ('run' in r) sum.listStarted++
      }
    }
  } catch (e) {
    log('list triggers failed', e)
    sum.failed++
  }
  try {
    const due = await pool.query(
      `SELECT * FROM workflow_runs
        WHERE status IN ('running', 'waiting') AND (lease_until IS NULL OR lease_until < $1)
          AND ((wake_at IS NOT NULL AND wake_at <= $1) OR (status = 'running' AND wake_at IS NULL))
        ORDER BY COALESCE(wake_at, updated_at) LIMIT $2`,
      [now, budget]
    )
    for (const row of due.rows ?? []) {
      try {
        if (row.wait) {
          const res = await resumeFor(toRun(row), 'timeout').catch(() => null)
          sum.timedOut++
          if (!res || isKeepWaiting(res)) continue
          await logRunEvent(row.id, row.workflow_id, { level: 'warn', kind: 'wait', message: `Timed out waiting for ${row.wait?.event ?? 'an event'}`, data: { port: res.port }, nodeId: row.wait?.nodeId ?? null }).catch(() => {})
          await advanceRun(row.id, res, row.wait?.nodeId ?? null)
        } else {
          sum.resumed++
          await advanceRun(row.id)
        }
      } catch (e) {
        sum.failed++
        log(`run ${row.id} failed in the tick`, e)
      }
    }
  } catch (e) {
    log('due runs failed', e)
    sum.failed++
  }
  return sum
}

/**
 * Fails open runs older than their workflow's run time limit (settings.runTimeoutMinutes) with run_timeout, and stops the
 * agent job one waits on. The outreach cron calls it each tick. Never throws.
 */
export async function failTimedOutRuns(now: Date = new Date()): Promise<{ failed: number }> {
  let failed = 0
  try {
    const r = await outreachPool().query(
      `SELECT r.id FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id
        WHERE r.status IN ('running', 'waiting') AND (r.lease_until IS NULL OR r.lease_until < $1)
          AND jsonb_typeof(w.settings->'runTimeoutMinutes') = 'number'
          AND r.started_at < $1::timestamptz - make_interval(mins => (w.settings->>'runTimeoutMinutes')::int)
        ORDER BY r.started_at LIMIT ${TIMEOUT_BATCH}`,
      [now]
    )
    for (const { id } of (r.rows ?? []) as { id: string }[]) {
      const run = await claim(id, now)
      if (!run) continue
      const jobId = (run.wait as { match?: { jobId?: unknown } } | null)?.match?.jobId
      await finish(run, 'failed', { error: 'run_timeout' })
      failed++
      if (typeof jobId === 'string') {
        const { cancelJob } = await import('../../agent/jobs')
        await cancelJob(jobId, 'workflow', 'run_timeout').catch(() => {})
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
 * The outreach-triggers cron: for each active store-event workflow, the same poll the task agents use. The run's
 * sourceRef is <event>:<order or checkout>, so one occurrence never starts twice.
 */
export async function startEventTriggeredRuns(now: Date = new Date()): Promise<EventStarts> {
  const sum: EventStarts = { workflows: 0, candidates: 0, started: 0, skipped: 0 }
  const { findTriggerCandidates } = await import('../../agent/store/triggers')
  for (const { wf, trigger } of await activeWorkflows('trigger.event')) {
    const event = String(trigger.config?.event ?? '')
    const poll = EVENT_POLL[event]
    if (!poll || wf.audience !== 'shopper') continue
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
        const contact = await upsertWorkflowContact('shopper', { phone: String(phone ?? ''), name: typeof first_name === 'string' ? first_name : null })
        const r = await startRun({ workflowId: wf.id, subject: { type: 'contact', id: contact.id }, source: 'event', sourceRef: `${event}:${c.sourceRef}`, triggerData: data, advance: sum.started < INLINE_START })
        if ('run' in r) sum.started++
        else sum.skipped++
      }
    } catch (e) {
      log(`event poll of ${wf.slug} failed`, e)
    }
  }
  return sum
}
