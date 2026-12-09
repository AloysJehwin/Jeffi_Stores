import { randomUUID } from 'node:crypto'
import { outreachPool } from '../../db'
import { recordEvent } from '../../events'
import { leadScope } from '../../lead-facts'
import type { OutreachContact } from '../../types'
import { expandBuilders } from '../builders'
import { NODE_NAMES_KEY } from '../expr'
import { graphTools, nodeById, withDefaults } from '../graph'
import type { NodeContext } from '../nodes/types'
import { keepsSecrets } from '../library/hooks'
import { NO_CONTACT, recipientScope } from '../recipient'
import { currentRunLog, logRunEvent, type LogLine } from '../run-log'
import { toRun } from '../runs'
import { getVersion, getWorkflowRow } from '../store'
import { renderTemplateAsync, type ExpressionFailure } from '../template'
import { isTestRecipient } from '../test-numbers'
import type { WorkflowGraph, WorkflowNode, WorkflowRowFull, WorkflowRunRow, WorkflowStepStatus } from '../types'
import { cancelRunBranches, type Q } from './branches'
import { emitWorkflowEvent } from './events'
import { onFailure } from './failure'

const LEASE_MS = 90_000
export const HEARTBEAT_MS = 30_000
/** A node output kept on the run context, and the whole context; past the first the full output stays on the step. */
export const MAX_OUTPUT_BYTES = 32 * 1024
export const MAX_CONTEXT_BYTES = 512 * 1024
const MAX_STEP_BYTES = 64 * 1024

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
  // A builder is its plain nodes: the run never sees the boxes.
  const graph = expandBuilders(version.graph)
  return { wf, graph, nodes: nodeById(graph), tools: graphTools(graph) }
}

export { NO_CONTACT }

export async function freshContact(id: string | null): Promise<OutreachContact | null> {
  if (!id) return NO_CONTACT
  const r = await outreachPool().query(`SELECT * FROM outreach_contacts WHERE id = $1`, [id])
  return r.rows[0] ?? null
}

/** What templates see: the input item, the previous node's output, the recipient, and `lead`, what is known now about the one the run is about (what they said beats the input); `contact` is the deprecated alias of the input plus the recipient's row ids. */
const scopeOf = (run: WorkflowRunRow, c: OutreachContact, l?: Loaded) => {
  const input = run.context.trigger?.data ?? {}
  const prev = run.context.prev
  return {
    input,
    json: prev ? (run.context.nodes[prev] as Record<string, unknown> | undefined) ?? {} : {},
    recipient: recipientScope(c),
    lead: leadScope(c === NO_CONTACT ? null : c, input),
    contact: c === NO_CONTACT ? { ...input } : { ...input, phone: c.phone, id: c.id, language: c.language },
    trigger: run.context.trigger,
    vars: run.context.vars,
    nodes: run.context.nodes,
    env: l?.wf.settings?.variables ?? {},
    run: { id: run.id, workflowId: run.workflow_id, source: run.source, test: !!run.is_test, startedAt: run.started_at },
    // $('Node name') reads an earlier node by its label (expr/index.ts).
    [NODE_NAMES_KEY]: l ? nodeNames(l.graph) : {},
  }
}

/** Label → node id, for $('Node name'); a label two nodes share points at neither. */
export function nodeNames(graph: WorkflowGraph): Record<string, string> {
  const out: Record<string, string> = {}
  const twice = new Set<string>()
  for (const n of graph.nodes) {
    const name = (n.label ?? '').trim()
    if (!name) continue
    if (out[name] !== undefined) twice.add(name)
    else out[name] = n.id
  }
  for (const name of twice) delete out[name]
  return out
}

// {{secrets.*}} stays unrendered for the HTTP request node, which resolves it in its headers only.
const keepSecrets = { keep: (p: string) => p.startsWith('secrets.') }

export async function nodeContext(run: WorkflowRunRow, l: Loaded, node: WorkflowNode, contact: OutreachContact, now: Date, signal: AbortSignal = new AbortController().signal, extra: Record<string, unknown> = {}): Promise<NodeContext> {
  // `extra` adds engine-only keys, e.g. a tool call's arguments for $fromAI (TOOL_ARGS_KEY).
  const scope = { ...scopeOf(run, contact, l), ...extra }
  const failed: ExpressionFailure[] = []
  const config = await renderTemplateAsync(withDefaults(node.type, node.config), scope, { ...(keepsSecrets(node.type) ? keepSecrets : {}), onError: f => failed.push(f) })
  for (const f of failed) await runLog(run, { level: 'warn', kind: 'node', message: `${f.field}: the expression failed and rendered empty (${f.message})`, data: { field: f.field, expression: f.expression, error: f.message } })
  return {
    run,
    workflow: { id: l.wf.id, slug: l.wf.slug, testNumbers: l.wf.settings?.testNumbers ?? [] },
    graph: l.graph,
    node,
    config,
    contact,
    scope,
    allowedTools: l.tools,
    now,
    signal,
    testRecipient: contact !== NO_CONTACT && (await isTestRecipient(contact.phone, l.wf.settings)),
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
  return s.length <= MAX_STEP_BYTES ? v : { truncated: true, preview: s.slice(0, 2000) }
}

export async function recordStep(run: WorkflowRunRow, node: WorkflowNode, status: WorkflowStepStatus, port: string | null, input: unknown, output: unknown, error: string | null, startedAt: Date, attempt = 1, branchId: string | null = null): Promise<void> {
  // Written only while this advancer still holds the lease.
  const r = await outreachPool().query(
    `INSERT INTO workflow_steps (run_id, node_id, node_type, status, port, input, output, error, started_at, finished_at, seq, attempt, branch_id)
     SELECT $1::uuid, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9::timestamptz, now(), $10::int, $11::int, $13::uuid
      WHERE EXISTS (SELECT 1 FROM workflow_runs WHERE id = $1::uuid AND lease_token = $12::uuid)`,
    [run.id, node.id, node.type, status, port, input == null ? null : JSON.stringify(cap(input)), output == null ? null : JSON.stringify(cap(output)), error, startedAt, run.steps, attempt, run.lease_token ?? null, branchId]
  )
  if (r.rowCount === 0) log(`lease lost: step of run ${run.id} not written`)
}

/**
 * Writes the run's state. `lease` keeps it claimed a little longer; terminal and parked states release it. False when
 * the run was cancelled meanwhile: the write is refused so a cancel is never undone, and the caller stops.
 */
export async function save(run: WorkflowRunRow, lease: boolean, extra?: (q: Q) => Promise<void>): Promise<boolean> {
  const sql = `UPDATE workflow_runs SET status = $2, current_node_id = $3, context = $4, wait = $5, wake_at = $6, steps = $7, outcome = $8, error = $9, finished_at = $10,
            lease_until = $11, updated_at = now(), admitted_at = COALESCE(admitted_at, $12), advance_errors = 0, last_advance_error = NULL
      WHERE id = $1 AND status IN ('running', 'waiting') AND lease_token = $13::uuid`
  const params = [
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
    run.lease_token ?? null,
  ]
  let ok: boolean
  if (!extra) ok = (await outreachPool().query(sql, params)).rowCount !== 0
  else {
    // The run's state and its branch rows change together or not at all.
    const client = await outreachPool().connect()
    try {
      await client.query('BEGIN')
      ok = (await client.query(sql, params)).rowCount !== 0
      if (ok) await extra(client)
      await client.query(ok ? 'COMMIT' : 'ROLLBACK')
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {})
      throw e
    } finally {
      client.release()
    }
  }
  if (!ok) await noteRefused(run)
  return ok
}

/** A refused write is either a cancel (status closed) or a lost lease (another advancer owns the run); the second is logged. */
async function noteRefused(run: WorkflowRunRow): Promise<void> {
  try {
    const r = await outreachPool().query(`SELECT status, lease_token FROM workflow_runs WHERE id = $1`, [run.id])
    const row = r.rows?.[0]
    if (row && ['running', 'waiting'].includes(row.status) && row.lease_token !== run.lease_token) log(`lease lost: run ${run.id} is held by another advancer; this one stops`)
  } catch {
    /* the refusal stands either way */
  }
}

/** Pushes the lease on while a node runs. False when the run was cancelled or another advancer holds it now. */
export async function renewLease(run: WorkflowRunRow): Promise<boolean> {
  const r = await outreachPool().query(
    `UPDATE workflow_runs SET lease_until = $2 WHERE id = $1 AND status IN ('running', 'waiting') AND lease_token = $3::uuid RETURNING id`,
    [run.id, new Date(Date.now() + LEASE_MS), run.lease_token ?? null]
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
  // Branches still open (a failure, an End, a time limit) are cancelled with the run.
  if ((run.context as unknown as { _branched?: boolean })._branched) await cancelRunBranches(run.id).catch(() => {})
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
  // A child run (a Sub-workflow, a fan-out item, a re-run) tells its parent, which may wait for it (C9). The event goes to the
  // parent run's subject, so a child about another contact still reaches it.
  if (run.parent_run_id || /^(sub|each|call):/.test(run.source_ref ?? '')) {
    await runLog(run, { kind: 'event', message: 'Event out: workflow.finished (to the parent run)', data: { status, outcome: run.outcome }, nodeId: null })
    let subjectType = run.subject_type
    let subjectId = run.subject_id
    if (run.parent_run_id) {
      const p = await outreachPool().query(`SELECT subject_type, subject_id FROM workflow_runs WHERE id = $1`, [run.parent_run_id]).catch(() => null)
      const row = p?.rows?.[0]
      if (row) {
        subjectType = row.subject_type
        subjectId = row.subject_id ?? null
      }
    }
    await emitWorkflowEvent({
      kind: 'workflow.finished',
      subjectType,
      subjectId,
      data: { runId: run.id, parentRunId: run.parent_run_id ?? null, status, outcome: run.outcome, result: run.context.result ?? null },
      dedupeKey: `finished:${run.id}`,
    })
  }
  if (status === 'failed') await onFailure(run)
}

/** Takes the run's lease. With `waitNodeId`, only while the run still waits at that node: an answer read at one wait
 *  never lands on the next one after another event moved the run on. */
export async function claim(runId: string, now: Date, waitNodeId: string | null = null): Promise<WorkflowRunRow | null> {
  const token = randomUUID()
  const r = await outreachPool().query(
    `UPDATE workflow_runs SET lease_until = $2, lease_token = $5::uuid, updated_at = now() WHERE id = $1 AND status IN ('running', 'waiting') AND (lease_until IS NULL OR lease_until < $3)
       AND ($4::text IS NULL OR wait->>'nodeId' = $4) RETURNING *`,
    [runId, new Date(now.getTime() + LEASE_MS), now, waitNodeId, token]
  )
  const row = r.rows[0]
  if (!row) return null
  const run = toRun(row)
  run.lease_token = token
  run.advance_errors = Number(row.advance_errors ?? 0)
  return run
}
