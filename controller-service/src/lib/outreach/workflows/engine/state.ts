import { outreachPool } from '../../db'
import { recordEvent } from '../../events'
import type { OutreachContact } from '../../types'
import { graphTools, nodeById, withDefaults } from '../graph'
import type { NodeContext } from '../nodes/types'
import { currentRunLog, logRunEvent, type LogLine } from '../run-log'
import { toRun } from '../runs'
import { getVersion, getWorkflowRow } from '../store'
import { renderTemplate } from '../template'
import type { WorkflowGraph, WorkflowNode, WorkflowRowFull, WorkflowRunRow, WorkflowStepStatus } from '../types'
import { emitWorkflowEvent } from './events'
import { onFailure } from './failure'

const LEASE_MS = 90_000

export const log = (msg: string, e?: unknown) => console.error(`[workflow] ${msg}`, e instanceof Error ? e.message : e ?? '')

// ---- loading ----

export interface Loaded {
  wf: WorkflowRowFull
  graph: WorkflowGraph
  nodes: Map<string, WorkflowNode>
  tools: string[]
}

export async function load(run: Pick<WorkflowRunRow, 'workflow_id' | 'version_id'>): Promise<Loaded | null> {
  const [wf, version] = await Promise.all([getWorkflowRow(run.workflow_id), getVersion(run.version_id)])
  if (!wf || !version) return null
  return { wf, graph: version.graph, nodes: nodeById(version.graph), tools: graphTools(version.graph) }
}

export async function freshContact(id: string | null): Promise<OutreachContact | null> {
  if (!id) return null
  const r = await outreachPool().query(`SELECT * FROM outreach_contacts WHERE id = $1`, [id])
  return r.rows[0] ?? null
}

/** What {{contact.*}} sees: the columns, over whatever the lead's extra holds. */
const contactScope = (c: OutreachContact): Record<string, unknown> => ({
  ...(c.extra && typeof c.extra === 'object' ? c.extra : {}),
  id: c.id,
  phone: c.phone,
  business_name: c.business_name,
  owner_name: c.owner_name,
  name: c.owner_name ?? c.business_name,
  category: c.category,
  city: c.city,
  address: c.address,
  language: c.language,
  status: c.status,
  kind: c.kind ?? 'lead',
})

const scopeOf = (run: WorkflowRunRow, c: OutreachContact, l?: Loaded) => ({
  contact: contactScope(c),
  trigger: run.context.trigger,
  vars: run.context.vars,
  nodes: run.context.nodes,
  env: l?.wf.settings?.variables ?? {},
  run: { id: run.id, workflowId: run.workflow_id, source: run.source, test: !!run.is_test, startedAt: run.started_at },
})

// {{secrets.*}} stays unrendered for the HTTP request node, which resolves it in its headers only.
const keepSecrets = { keep: (p: string) => p.startsWith('secrets.') }

export function nodeContext(run: WorkflowRunRow, l: Loaded, node: WorkflowNode, contact: OutreachContact, now: Date): NodeContext {
  const scope = scopeOf(run, contact, l)
  return {
    run,
    workflow: { id: l.wf.id, slug: l.wf.slug, audience: l.wf.audience ?? 'lead' },
    graph: l.graph,
    node,
    config: renderTemplate(withDefaults(node.type, node.config), scope, node.type === 'http.request' ? keepSecrets : undefined),
    contact,
    scope,
    allowedTools: l.tools,
    now,
  }
}

/** A line for this run: into the advance's buffer when inside one, else written on its own. */
export function runLog(run: WorkflowRunRow, line: LogLine): Promise<void> {
  const l = currentRunLog()
  if (l && l.runId === run.id) {
    l.add(line)
    return Promise.resolve()
  }
  return logRunEvent(run.id, run.workflow_id, line).catch(() => {})
}

// ---- saving ----

const cap = (v: unknown): unknown => {
  if (v == null) return null
  const s = JSON.stringify(v)
  return s.length <= 8000 ? v : { truncated: true, preview: s.slice(0, 2000) }
}

export async function recordStep(run: WorkflowRunRow, node: WorkflowNode, status: WorkflowStepStatus, port: string | null, input: unknown, output: unknown, error: string | null, startedAt: Date, attempt = 1): Promise<void> {
  await outreachPool().query(
    `INSERT INTO workflow_steps (run_id, node_id, node_type, status, port, input, output, error, started_at, finished_at, seq, attempt)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10, $11)`,
    [run.id, node.id, node.type, status, port, input == null ? null : JSON.stringify(cap(input)), output == null ? null : JSON.stringify(cap(output)), error, startedAt, run.steps, attempt]
  )
}

/**
 * Writes the run's state. `lease` keeps it claimed a little longer; terminal and parked states release it. False when
 * the run was cancelled meanwhile: the write is refused so a cancel is never undone, and the caller stops.
 */
export async function save(run: WorkflowRunRow, lease: boolean): Promise<boolean> {
  const r = await outreachPool().query(
    `UPDATE workflow_runs SET status = $2, current_node_id = $3, context = $4, wait = $5, wake_at = $6, steps = $7, outcome = $8, error = $9, finished_at = $10,
            lease_until = $11, updated_at = now(), admitted_at = COALESCE(admitted_at, $12) WHERE id = $1 AND status IN ('running', 'waiting')`,
    [
      run.id,
      run.status,
      run.current_node_id,
      JSON.stringify(run.context),
      run.wait ? JSON.stringify(run.wait) : null,
      run.wake_at,
      run.steps,
      run.outcome,
      run.error,
      run.finished_at,
      lease ? new Date(Date.now() + LEASE_MS) : null,
      run.admitted_at ?? null,
    ]
  )
  return r.rowCount !== 0
}

export async function finish(run: WorkflowRunRow, status: 'completed' | 'failed', patch: { outcome?: string | null; error?: string | null }): Promise<void> {
  run.status = status
  run.wait = null
  run.wake_at = null
  run.outcome = patch.outcome ?? (status === 'failed' ? 'failed' : null)
  run.error = patch.error ?? null
  run.finished_at = new Date().toISOString()
  if (!(await save(run, false))) return
  const ms = Date.parse(run.finished_at) - Date.parse(run.started_at)
  await runLog(run, {
    level: status === 'failed' ? 'error' : 'info',
    kind: 'run',
    message: status === 'failed' ? `Run failed: ${run.error ?? run.outcome}` : `Run completed${run.outcome ? `: ${run.outcome}` : ''}`,
    data: { status, outcome: run.outcome, error: run.error, steps: run.steps },
    durationMs: Number.isFinite(ms) ? ms : null,
    nodeId: null,
  })
  if (run.subject_id) await recordEvent(run.subject_id, 'workflow_run_finished', { actor: 'workflow', data: { runId: run.id, workflowId: run.workflow_id, status, outcome: run.outcome, error: run.error } }).catch(() => {})
  // A run started by a Sub-workflow node (source_ref 'sub:...') tells its parent, which waits for it.
  if (run.source_ref?.startsWith('sub:')) {
    await runLog(run, { kind: 'event', message: 'Event out: workflow.finished (to the parent run)', data: { status, outcome: run.outcome }, nodeId: null })
    await emitWorkflowEvent({ kind: 'workflow.finished', subjectType: 'contact', subjectId: run.subject_id, data: { runId: run.id, status, outcome: run.outcome } })
  }
  if (status === 'failed') await onFailure(run)
}

/** Takes the run's lease. With `waitNodeId`, only while the run still waits at that node: an answer read at one wait
 *  never lands on the next one after another event moved the run on. */
export async function claim(runId: string, now: Date, waitNodeId: string | null = null): Promise<WorkflowRunRow | null> {
  const r = await outreachPool().query(
    `UPDATE workflow_runs SET lease_until = $2, updated_at = now() WHERE id = $1 AND status IN ('running', 'waiting') AND (lease_until IS NULL OR lease_until < $3)
       AND ($4::text IS NULL OR wait->>'nodeId' = $4) RETURNING *`,
    [runId, new Date(now.getTime() + LEASE_MS), now, waitNodeId]
  )
  return r.rows[0] ? toRun(r.rows[0]) : null
}
