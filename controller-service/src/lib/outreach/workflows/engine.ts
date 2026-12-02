import { phoneBusy } from '../agent/jobs'
import { graphTools, edgeFrom, nodeById, triggerNode, withDefaults } from './graph'
import { settingsProgram } from '../agent/runtime'
import { outreachPool } from '../db'
import { recordEvent } from '../events'
import { normalizePhone } from '../phone'
import { getProgramState } from '../program-state'
import { mayReach } from '../reach'
import { isSuppressed } from '../suppress'
import type { OutreachContact } from '../types'
import { NODE_EXECUTORS } from './nodes'
import { NIL_UUID } from './nodes/shared'
import { isKeepWaiting, type KeepWaiting, type NodeContext, type ResumeResult } from './nodes/types'
import { nodePorts, nodeSpec, type NodeSpec } from './node-manifest'
import { startRun, toRun, upsertWorkflowContact } from './runs'
import { getVersion, getWorkflowRow, toWorkflow } from './store'
import { renderTemplate } from './template'
import { EVENT_INPUTS, EVENT_POLL } from './trigger-inputs'
import {
  MAX_STEPS_PER_ADVANCE,
  MAX_STEPS_PER_RUN,
  type NodeResult,
  type WaitSpec,
  type WorkflowEvent,
  type WorkflowGraph,
  type WorkflowNode,
  type WorkflowRowFull,
  type WorkflowRunRow,
  type WorkflowRunStatus,
  type WorkflowStepStatus,
} from './types'

// The workflow engine (docs/plans/OUTREACH_WORKFLOWS.md). A run is advanced by whoever holds its lease: an event
// (emitWorkflowEvent), the cron (runDueWorkflows) or the start itself. Each node's step is saved before the next
// begins, so a crash re-runs at most the node that was in flight. Nothing here throws into its caller.

const LEASE_MS = 90_000
const TICK_LIMIT = 200
const PER_WORKFLOW_EVENTS = 100
const INLINE_START = 25
const LOOKBACK_MIN = 180
const DISABLED_RETRY_MIN = 30
const BUSY_RETRY_MIN = 5
const AGENT_NODES = new Set(['ai.agent', 'call.place', 'agent.team'])

const log = (msg: string, e?: unknown) => console.error(`[workflow] ${msg}`, e instanceof Error ? e.message : e ?? '')
const errText = (e: unknown) => ((e as Error)?.message || 'error').slice(0, 300)

// ---- loading ----

interface Loaded {
  wf: WorkflowRowFull
  graph: WorkflowGraph
  nodes: Map<string, WorkflowNode>
  tools: string[]
}

async function load(run: Pick<WorkflowRunRow, 'workflow_id' | 'version_id'>): Promise<Loaded | null> {
  const [wf, version] = await Promise.all([getWorkflowRow(run.workflow_id), getVersion(run.version_id)])
  if (!wf || !version) return null
  return { wf, graph: version.graph, nodes: nodeById(version.graph), tools: graphTools(version.graph) }
}

async function freshContact(id: string | null): Promise<OutreachContact | null> {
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

const scopeOf = (run: WorkflowRunRow, c: OutreachContact) => ({ contact: contactScope(c), trigger: run.context.trigger, vars: run.context.vars, nodes: run.context.nodes })

function nodeContext(run: WorkflowRunRow, l: Loaded, node: WorkflowNode, contact: OutreachContact, now: Date): NodeContext {
  return {
    run,
    workflow: { id: l.wf.id, slug: l.wf.slug, audience: l.wf.audience ?? 'lead' },
    graph: l.graph,
    node,
    config: renderTemplate(withDefaults(node.type, node.config), scopeOf(run, contact)),
    contact,
    scope: scopeOf(run, contact),
    allowedTools: l.tools,
    now,
  }
}

// ---- saving ----

const cap = (v: unknown): unknown => {
  if (v == null) return null
  const s = JSON.stringify(v)
  return s.length <= 8000 ? v : { truncated: true, preview: s.slice(0, 2000) }
}

async function recordStep(run: WorkflowRunRow, node: WorkflowNode, status: WorkflowStepStatus, port: string | null, input: unknown, output: unknown, error: string | null, startedAt: Date): Promise<void> {
  await outreachPool().query(
    `INSERT INTO workflow_steps (run_id, node_id, node_type, status, port, input, output, error, started_at, finished_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())`,
    [run.id, node.id, node.type, status, port, input == null ? null : JSON.stringify(cap(input)), output == null ? null : JSON.stringify(cap(output)), error, startedAt]
  )
}

/**
 * Writes the run's state. `lease` keeps it claimed a little longer; terminal and parked states release it. False when
 * the run was cancelled meanwhile: the write is refused so a cancel is never undone, and the caller stops.
 */
async function save(run: WorkflowRunRow, lease: boolean): Promise<boolean> {
  const r = await outreachPool().query(
    `UPDATE workflow_runs SET status = $2, current_node_id = $3, context = $4, wait = $5, wake_at = $6, steps = $7, outcome = $8, error = $9, finished_at = $10,
            lease_until = $11, updated_at = now() WHERE id = $1 AND status IN ('running', 'waiting')`,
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
    ]
  )
  return r.rowCount !== 0
}

async function finish(run: WorkflowRunRow, status: 'completed' | 'failed', patch: { outcome?: string | null; error?: string | null }): Promise<void> {
  run.status = status
  run.wait = null
  run.wake_at = null
  run.outcome = patch.outcome ?? (status === 'failed' ? 'failed' : null)
  run.error = patch.error ?? null
  run.finished_at = new Date().toISOString()
  if (!(await save(run, false))) return
  if (run.subject_id) await recordEvent(run.subject_id, 'workflow_run_finished', { actor: 'workflow', data: { runId: run.id, workflowId: run.workflow_id, status, outcome: run.outcome, error: run.error } }).catch(() => {})
  // A run started by a Sub-workflow node (source_ref 'sub:...') tells its parent, which waits for it.
  if (run.source_ref?.startsWith('sub:')) await emitWorkflowEvent({ kind: 'workflow.finished', subjectType: 'contact', subjectId: run.subject_id, data: { runId: run.id, status, outcome: run.outcome } })
}

// ---- the gate ----

/** Every channel node goes through here first: who may be contacted, and when. Null lets the node run. */
async function gate(contact: OutreachContact): Promise<NodeResult | null> {
  if (contact.opted_out_at || contact.status === 'opted_out' || contact.status === 'suppressed' || (await isSuppressed(contact.phone))) return { kind: 'end', outcome: 'opted_out' }
  if (contact.handoff_at) return { kind: 'end', outcome: 'handed_off' }
  const state = await getProgramState(settingsProgram(contact)).catch(() => null)
  if (!mayReach(state, contact.phone)) return { kind: 'delay', until: new Date(Date.now() + DISABLED_RETRY_MIN * 60_000).toISOString(), blocked: true, reason: 'program_disabled' }
  return null
}

/**
 * The per-phone advisory lock is held (in a transaction) while the node runs, so the job runner's claim for the same
 * number waits behind it. Agent nodes also refuse while any job or agent run holds the phone; other sends only while a
 * call is live, since an idle Showcase run is no reason to hold back a message.
 */
async function withPhoneLock(contact: OutreachContact, type: string, fn: () => Promise<NodeResult>): Promise<NodeResult> {
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [contact.phone])
    const busy = AGENT_NODES.has(type)
      ? await phoneBusy(contact.phone, NIL_UUID, client)
      : (await client.query(`SELECT 1 FROM outreach_calls oc JOIN outreach_contacts c ON c.id = oc.contact_id WHERE c.phone = $1 AND oc.ended_at IS NULL LIMIT 1`, [contact.phone])).rows.length > 0
    if (busy) {
      await client.query('ROLLBACK')
      return { kind: 'delay', until: new Date(Date.now() + BUSY_RETRY_MIN * 60_000).toISOString(), blocked: true, reason: 'phone_busy' }
    }
    const r = await fn()
    await client.query('COMMIT')
    return r
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

async function execute(ctx: NodeContext, spec: NodeSpec): Promise<NodeResult> {
  const exec = NODE_EXECUTORS[ctx.node.type]
  if (!spec.channel) return exec.execute(ctx)
  const blocked = await gate(ctx.contact)
  if (blocked) return blocked
  return withPhoneLock(ctx.contact, ctx.node.type, () => exec.execute(ctx))
}

// ---- advancing ----

/** Records a node's output on the run; a reply also becomes {{nodes.last_reply.*}}. */
function applyOutput(run: WorkflowRunRow, node: WorkflowNode, output: Record<string, unknown> | undefined, vars?: Record<string, unknown>, config?: Record<string, unknown>): void {
  const out = output ?? {}
  run.context.nodes[node.id] = out
  if (vars) run.context.vars = { ...run.context.vars, ...vars }
  if (node.type === 'wait.reply' || (node.type === 'wait.event' && (config?.event ?? node.config?.event) === 'whatsapp.reply') || (node.type === 'wait.any' && out.event === 'whatsapp.reply')) run.context.nodes.last_reply = out
}

/** Takes the run's lease. With `waitNodeId`, only while the run still waits at that node: an answer read at one wait
 *  never lands on the next one after another event moved the run on. */
async function claim(runId: string, now: Date, waitNodeId: string | null = null): Promise<WorkflowRunRow | null> {
  const r = await outreachPool().query(
    `UPDATE workflow_runs SET lease_until = $2, updated_at = now() WHERE id = $1 AND status IN ('running', 'waiting') AND (lease_until IS NULL OR lease_until < $3)
       AND ($4::text IS NULL OR wait->>'nodeId' = $4) RETURNING *`,
    [runId, new Date(now.getTime() + LEASE_MS), now, waitNodeId]
  )
  return r.rows[0] ? toRun(r.rows[0]) : null
}

/**
 * Moves one run forward until it waits, ends or has taken MAX_STEPS_PER_ADVANCE steps (the cron picks it up again).
 * `resume` is the exit a waiting node's event (or timeout) chose. Null when the run is not open or another caller holds
 * its lease.
 */
export async function advanceRun(runId: string, resume?: ResumeResult, waitNodeId?: string | null): Promise<{ status: WorkflowRunStatus } | null> {
  const now = new Date()
  let run: WorkflowRunRow | null = null
  try {
    run = await claim(runId, now, resume ? waitNodeId ?? null : null)
    if (!run) return null
    return await drive(run, resume)
  } catch (e) {
    log(`run ${runId} could not advance`, e)
    // Back off: the lease lapses and the cron tries again.
    if (run) await outreachPool().query(`UPDATE workflow_runs SET lease_until = $2 WHERE id = $1 AND status IN ('running', 'waiting')`, [runId, new Date(Date.now() + 2 * 60_000)]).catch(() => {})
    return null
  }
}

async function drive(run: WorkflowRunRow, resume?: ResumeResult): Promise<{ status: WorkflowRunStatus }> {
  const l = await load(run)
  if (!l) {
    await finish(run, 'failed', { error: 'workflow_missing' })
    return { status: 'failed' }
  }
  const { graph, nodes } = l

  if (resume) {
    const waiting = nodes.get(run.wait?.nodeId ?? run.current_node_id ?? '')
    if (!waiting) {
      await finish(run, 'failed', { error: 'node_missing' })
      return { status: 'failed' }
    }
    const t0 = new Date()
    await recordStep(run, waiting, 'ok', resume.port, null, resume.output ?? null, null, t0)
    applyOutput(run, waiting, resume.output)
    run.steps++
    run.wait = null
    run.wake_at = null
    run.status = 'running'
    const edge = edgeFrom(graph, waiting.id, resume.port)
    if (!edge) {
      await finish(run, 'completed', { outcome: 'done' })
      return { status: 'completed' }
    }
    run.current_node_id = edge.to
    if (!(await save(run, true))) return { status: 'cancelled' }
  } else if (run.wait) {
    // Parked on an event; only that event (or its timeout, via the cron) moves it.
    await outreachPool().query(`UPDATE workflow_runs SET lease_until = NULL WHERE id = $1`, [run.id])
    return { status: 'waiting' }
  } else {
    run.status = 'running'
    run.wake_at = null
  }

  for (let i = 0; i < MAX_STEPS_PER_ADVANCE; i++) {
    if (run.steps >= MAX_STEPS_PER_RUN) {
      await finish(run, 'failed', { error: 'step_limit' })
      return { status: 'failed' }
    }
    const node = nodes.get(run.current_node_id ?? '')
    const spec = node ? nodeSpec(node.type) : null
    if (!node || !spec || !NODE_EXECUTORS[node.type]) {
      await finish(run, 'failed', { error: node ? `unknown_node:${node.type}` : 'node_missing' })
      return { status: 'failed' }
    }
    const contact = await freshContact(run.subject_id)
    if (!contact) {
      await finish(run, 'failed', { error: 'no_contact' })
      return { status: 'failed' }
    }
    const now = new Date()
    const ctx = nodeContext(run, l, node, contact, now)
    let result: NodeResult
    try {
      result = await execute(ctx, spec)
    } catch (e) {
      result = nodePorts(node).includes('error') ? { kind: 'next', port: 'error', output: { ok: false, error: errText(e) } } : { kind: 'fail', error: errText(e) }
    }
    // An executor that answers nothing usable fails the run instead of retrying it for ever.
    if (!result || !['next', 'wait', 'delay', 'end', 'fail'].includes((result as NodeResult).kind)) result = { kind: 'fail', error: 'invalid_result' }

    switch (result.kind) {
      case 'next': {
        const isError = result.port === 'error' || result.port === 'failed'
        await recordStep(run, node, isError ? 'error' : 'ok', result.port, ctx.config, result.output, isError ? String(result.output?.error ?? result.port) : null, now)
        applyOutput(run, node, result.output, result.vars, ctx.config)
        run.steps++
        const edge = edgeFrom(graph, node.id, result.port)
        if (!edge) {
          await finish(run, 'completed', { outcome: 'done' })
          return { status: 'completed' }
        }
        run.current_node_id = edge.to
        if (!(await save(run, true))) return { status: 'cancelled' }
        break
      }
      case 'wait': {
        await recordStep(run, node, 'waiting', null, ctx.config, result.output ?? result.wait, null, now)
        if (result.output) applyOutput(run, node, result.output, undefined, ctx.config)
        run.steps++
        run.status = 'waiting'
        run.wait = { ...result.wait, nodeId: node.id } as WaitSpec
        run.wake_at = result.wait.timeoutAt
        return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
      }
      case 'delay': {
        if (result.blocked) {
          // One log line per reason, not one per retry.
          const prior = run.context.nodes[node.id] as { blocked?: string } | undefined
          if (prior?.blocked !== result.reason) await recordStep(run, node, 'blocked', null, ctx.config, { reason: result.reason, until: result.until }, null, now)
          run.context.nodes[node.id] = { blocked: result.reason }
          run.status = 'waiting'
          run.wait = null
          run.wake_at = result.until
          return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
        }
        const until = Date.parse(result.until)
        const edge = edgeFrom(graph, node.id, 'out')
        await recordStep(run, node, 'ok', 'out', ctx.config, { until: result.until }, null, now)
        run.steps++
        run.context.nodes[node.id] = { until: result.until }
        if (!edge) {
          await finish(run, 'completed', { outcome: 'done' })
          return { status: 'completed' }
        }
        run.current_node_id = edge.to
        if (!(until > now.getTime())) {
          if (!(await save(run, true))) return { status: 'cancelled' }
          break
        }
        run.status = 'waiting'
        run.wait = null
        run.wake_at = result.until
        return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
      }
      case 'end': {
        await recordStep(run, node, 'ok', null, ctx.config, { outcome: result.outcome, ...(result.output ?? {}) }, null, now)
        run.steps++
        await finish(run, 'completed', { outcome: result.outcome })
        return { status: 'completed' }
      }
      case 'fail': {
        await recordStep(run, node, 'error', null, ctx.config, null, result.error, now)
        run.steps++
        await finish(run, 'failed', { error: result.error })
        return { status: 'failed' }
      }
    }
  }
  // Out of steps for this turn: stays running; the cron carries on.
  run.status = 'running'
  return { status: (await save(run, false)) ? 'running' : 'cancelled' }
}

// ---- events and timeouts ----

async function resumeFor(run: WorkflowRunRow, what: WorkflowEvent | 'timeout'): Promise<ResumeResult | KeepWaiting | null> {
  const l = await load(run)
  const node = l?.nodes.get(run.wait?.nodeId ?? '')
  if (!l || !node) return null
  const fallback = (): ResumeResult => {
    const ports = nodePorts(node)
    return what === 'timeout' ? { port: ports.includes('timeout') ? 'timeout' : ports.includes('failed') ? 'failed' : ports[0] ?? 'out', output: { timedOut: true } } : { port: ports[0] ?? 'out', output: { ...what.data } }
  }
  const exec = NODE_EXECUTORS[node.type]
  if (!exec?.resume) return fallback()
  try {
    const contact = await freshContact(run.subject_id)
    if (!contact) return fallback()
    return await exec.resume(nodeContext(run, l, node, contact, new Date()), what)
  } catch (e) {
    log(`resume of ${node.type} failed`, e)
    return fallback()
  }
}

// A list in `match` accepts any of its values (a team waiting on several jobs).
const matches = (wait: WaitSpec | null, data: Record<string, unknown>): boolean =>
  !!wait && Object.entries(wait.match ?? {}).every(([k, v]) => (Array.isArray(v) ? v.some(x => String(x) === String(data?.[k])) : String(data?.[k]) === String(v)))

/** A resume that is not done: saves the node's progress (and a narrowed match) on the run, which stays parked. */
async function keepWaiting(runId: string, k: KeepWaiting, waitNodeId: string | null = null): Promise<void> {
  const run = await claim(runId, new Date(), waitNodeId)
  if (!run) return
  const id = run.wait?.nodeId
  if (run.wait && id) {
    const prev = run.context.nodes[id]
    run.context.nodes[id] = { ...(prev && typeof prev === 'object' ? (prev as Record<string, unknown>) : {}), ...(k.progress ?? {}) }
    if (k.match) run.wait = { ...run.wait, match: k.match }
    await save(run, false)
  } else {
    await outreachPool().query(`UPDATE workflow_runs SET lease_until = NULL WHERE id = $1`, [run.id])
  }
}

/**
 * Resumes the run waiting for this event on this subject, if any: the newest wait when several match. Never throws;
 * callers use `void emitWorkflowEvent(...)` or look at `resumed`.
 */
export async function emitWorkflowEvent(event: WorkflowEvent): Promise<{ resumed: number }> {
  try {
    if (event.subjectType !== 'contact' || !event.subjectId) return { resumed: 0 }
    const r = await outreachPool().query(
      `SELECT * FROM workflow_runs WHERE subject_type = 'contact' AND subject_id = $1 AND status = 'waiting' AND (wait->>'event' = $2 OR wait->'events' @> to_jsonb($2::text)) ORDER BY updated_at DESC`,
      [event.subjectId, event.kind]
    )
    const hit = (r.rows ?? []).map(toRun).find(run => matches(run.wait, event.data ?? {}))
    if (!hit) return { resumed: 0 }
    const res = await resumeFor(hit, event)
    if (!res) return { resumed: 0 }
    if (isKeepWaiting(res)) {
      await keepWaiting(hit.id, res, hit.wait?.nodeId ?? null)
      return { resumed: 1 }
    }
    return { resumed: (await advanceRun(hit.id, res, hit.wait?.nodeId ?? null)) ? 1 : 0 }
  } catch (e) {
    log('event not delivered', e)
    return { resumed: 0 }
  }
}

/** site.ready / site.published for the contact's Showcase site (build and publish know the contact, not the site). */
export async function emitSiteEvent(contactId: string, kind: 'site.ready' | 'site.published', extra: Record<string, unknown> = {}): Promise<{ resumed: number }> {
  try {
    const r = await outreachPool().query(`SELECT showcase_site_id FROM outreach_contacts WHERE id = $1`, [contactId])
    return await emitWorkflowEvent({ kind, subjectType: 'contact', subjectId: contactId, data: { siteId: r.rows?.[0]?.showcase_site_id ?? null, ...extra } })
  } catch (e) {
    log('site event not delivered', e)
    return { resumed: 0 }
  }
}

/**
 * The contact an inbound WhatsApp may belong to because a workflow waits on its reply, for numbers the outreach router
 * would not otherwise claim (a lead that never became engaged, a shopper with no job). Null when none waits.
 */
export async function findWaitingContactByPhone(phone: string): Promise<OutreachContact | null> {
  try {
    const e164 = normalizePhone(phone)
    if (!e164) return null
    const r = await outreachPool().query(
      `SELECT c.* FROM outreach_contacts c JOIN workflow_runs w ON w.subject_type = 'contact' AND w.subject_id = c.id::text
        WHERE c.phone = $1 AND w.status = 'waiting' AND (w.wait->>'event' = 'whatsapp.reply' OR w.wait->'events' @> '"whatsapp.reply"'::jsonb) ORDER BY w.updated_at DESC LIMIT 1`,
      [e164]
    )
    return r.rows[0] ?? null
  } catch (e) {
    log('waiting contact lookup failed', e)
    return null
  }
}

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
 * run whose wake time has passed (a delay ends, a wait times out) or that is stuck running with a lapsed lease.
 * Bounded to 200 runs a tick.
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
  const { findTriggerCandidates } = await import('../agent/store/triggers')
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
