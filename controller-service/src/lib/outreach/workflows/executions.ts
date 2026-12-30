import { maskPhone } from '../agent/guards'
import { outreachPool } from '../db'
import { recordEvent } from '../events'
import { getList } from '../lists'
import { triggerNode } from './graph'
import { checkRows, ExecutionInputError, flatten, text } from './execution-rows'
import type { DndTick } from './dnd-gate'
import { coerceRow, subjectInput, workflowInputs, type WorkflowInput } from './inputs'
import type { RecipientDisplay } from './recipient'
import { cancelRun, listRuns, startRun, type RunSubjectInput, type WorkflowRunListRow } from './runs'
import { deleteRuns } from './run-rows'
import { getVersion, getWorkflowRow, WorkflowError } from './store'
import { snapshotDraftForTest } from './test-version'
import type { WorkflowActor, WorkflowGraph } from './types'

export { ExecutionInputError }

// Executions: one start of a workflow's published version for a set of subjects (workflow_executions). Test and
// production run the same way; a test only takes 1 to 5 rows. A row is the workflow's inputs (the trigger's schema). Runs are created in batches by the cron (50 a tick),
// so a list of thousands is fine; a test due now starts in the request. Plan: infra/docs/plans/WORKFLOWS_PLATFORM.md.

export const EXECUTION_MODES = ['test', 'production'] as const
export type ExecutionMode = (typeof EXECUTION_MODES)[number]
export const EXECUTION_STATUSES = ['scheduled', 'starting', 'running', 'completed', 'cancelled', 'failed'] as const
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number]
export type ExecutionRepeat = 'daily' | 'weekly'

export const TEST_MAX = 5
export const ROWS_MAX = 5000
export const BATCH = 50
const DUE_PER_TICK = 20
const DAY_MS = 86_400_000

export interface ExecutionRow {
  id: string
  workflowId: string
  workflowName: string
  version: number | null
  mode: ExecutionMode
  dry?: boolean
  status: ExecutionStatus
  source: { kind: 'rows' | 'list'; listId?: string; listName?: string | null }
  total: number
  started: number
  counts: { running: number; waiting: number; completed: number; failed: number; cancelled: number }
  scheduledAt: string
  repeat: ExecutionRepeat | null
  createdBy: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  error: string | null
  /** Subjects that could not start (the first 200) and how many in all. */
  skipped: ExecutionSkip[]
  skippedCount: number
}

export interface ExecutionSkip {
  row: number
  reason: string
  label?: string
}

const MAX_SKIPS = 200

export type ExecutionSourceInput = { kind: 'rows'; rows: Record<string, unknown>[] } | { kind: 'list'; listId: string; /** input name -> list column; the same name by default. */ mapping?: Record<string, string> }

export interface CreateExecutionInput {
  workflowId: string
  mode: ExecutionMode
  source: ExecutionSourceInput
  schedule?: { at?: string | null; repeat?: ExecutionRepeat | null }
  /** A dry run (test only): nothing is sent, any number will do. */
  dry?: boolean
  /** A test of the current draft, frozen as a test version; no publish needed. */
  draft?: boolean
  /** A person's tick for typed numbers not yet cleared for an advertising call: the shop agreed, or they checked it. */
  dnd?: DndTick[]
}

const cleanMapping = (m: Record<string, string> | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(m ?? {}).filter(([k, v]) => typeof k === 'string' && k.trim() && typeof v === 'string' && v.trim()).map(([k, v]) => [k, v.trim()]))

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v))
const isoOrNull = (v: unknown): string | null => (v == null ? null : iso(v))

const SELECT = `SELECT e.*, w.name AS workflow_name, v.version AS version_number, l.name AS list_name,
  (SELECT COALESCE(jsonb_object_agg(s.status, s.n), '{}'::jsonb) FROM (SELECT status, count(*)::int AS n FROM workflow_runs WHERE execution_id = e.id GROUP BY status) s) AS counts
  FROM workflow_executions e
  JOIN workflows w ON w.id = e.workflow_id
  LEFT JOIN workflow_versions v ON v.id = e.version_id
  LEFT JOIN outreach_lists l ON e.source->>'kind' = 'list' AND l.id::text = e.source->>'listId'`

function toExecution(r: any): ExecutionRow {
  const src = (r.source ?? { kind: 'rows' }) as { kind?: string; listId?: string }
  const c = (r.counts ?? {}) as Record<string, number>
  return {
    id: r.id,
    workflowId: r.workflow_id,
    workflowName: r.workflow_name,
    version: r.version_number == null ? null : Number(r.version_number),
    mode: r.mode,
    dry: !!r.dry,
    status: r.status,
    source: src.kind === 'list' ? { kind: 'list', listId: src.listId, listName: r.list_name ?? null } : { kind: 'rows' },
    total: Number(r.total),
    started: Number(r.started),
    counts: { running: Number(c.running ?? 0), waiting: Number(c.waiting ?? 0), completed: Number(c.completed ?? 0), failed: Number(c.failed ?? 0), cancelled: Number(c.cancelled ?? 0) },
    scheduledAt: iso(r.scheduled_at),
    repeat: r.repeat ?? null,
    createdBy: r.created_by ?? null,
    createdAt: iso(r.created_at),
    startedAt: isoOrNull(r.started_at),
    finishedAt: isoOrNull(r.finished_at),
    error: r.error ?? null,
    skipped: Array.isArray(r.skipped) ? r.skipped : [],
    skippedCount: Number(r.skipped_count ?? 0),
  }
}

async function fetchExecution(id: string): Promise<ExecutionRow | null> {
  const r = await outreachPool().query(`${SELECT} WHERE e.id = $1`, [id])
  return r.rows[0] ? toExecution(r.rows[0]) : null
}

// ---- inputs ----

/** The graph a test or an execution reads its schema from: the draft, the published version, else the draft. */
async function schemaGraph(wf: { current_version_id: string | null; draft_graph: WorkflowGraph }, draft: boolean): Promise<WorkflowGraph> {
  if (draft || !wf.current_version_id) return wf.draft_graph
  return (await getVersion(wf.current_version_id))?.graph ?? wf.draft_graph
}

/** What a run of the workflow takes: the trigger's inputs, the phone input the run is about, and the pinned test rows. */
export async function executionInputs(workflowId: string, draft = false): Promise<{ inputs: WorkflowInput[]; subject: string | null; sample: Record<string, unknown>[] }> {
  const wf = await getWorkflowRow(workflowId)
  if (!wf) throw new WorkflowError('Workflow not found', 404)
  const graph = await schemaGraph(wf, draft)
  const sample = triggerNode(graph)?.config?.sample
  const rows = (Array.isArray(sample) ? sample : []).filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r)).slice(0, TEST_MAX)
  return { inputs: workflowInputs(graph), subject: subjectInput(graph), sample: rows }
}

/** What a list row carries before mapping: the contact columns, then its extra fields. */
const LIST_COLUMNS = ['phone', 'business_name', 'owner_name', 'category', 'city', 'address', 'source', 'language']

// ---- creating ----

export async function createExecution(input: CreateExecutionInput, actor: WorkflowActor): Promise<ExecutionRow> {
  const wf = await getWorkflowRow(input.workflowId)
  if (!wf) throw new WorkflowError('Workflow not found', 404)
  if (!(EXECUTION_MODES as readonly string[]).includes(input.mode)) throw new ExecutionInputError('mode must be test or production')
  if (input.dry && input.mode !== 'test') throw new ExecutionInputError('A dry run is a test: it takes 1 to 5 rows')
  if (input.draft && input.mode !== 'test') throw new ExecutionInputError('Only a test runs the draft; publish to run it for real')
  if (!input.draft && !wf.current_version_id) throw new WorkflowError('Publish the workflow before running it', 409)

  const graph = await schemaGraph(wf, !!input.draft)
  const schema = { inputs: workflowInputs(graph), subject: subjectInput(graph) }
  let source: { kind: 'rows' } | { kind: 'list'; listId: string; mapping?: Record<string, string> }
  let inputs: Record<string, unknown>[] = []
  let total: number
  let clearTicked: (() => Promise<void>) | null = null

  if (input.source.kind === 'list') {
    if (input.mode === 'test') throw new ExecutionInputError('A test takes 1 to 5 rows typed in; a list is for a production execution')
    const list = await getList(input.source.listId)
    if (!list) throw new WorkflowError('List not found', 404)
    const mapping = cleanMapping(input.source.mapping)
    const have = new Set([...LIST_COLUMNS, ...Object.keys(list.mapping ?? {}), ...Object.keys(mapping)])
    const missing = schema.inputs.filter(i => i.required && i.default === undefined && !have.has(i.name)).map(i => i.name)
    if (missing.length) throw new ExecutionInputError(`The list does not have every column the workflow needs. Missing: ${missing.join(', ')}`, missing)
    total = Number((await outreachPool().query(`SELECT count(*)::int AS n FROM outreach_contacts WHERE list_id = $1`, [list.id])).rows[0]?.n ?? 0)
    if (total < 1) throw new ExecutionInputError('The list has no contacts yet')
    source = { kind: 'list', listId: list.id, ...(Object.keys(mapping).length ? { mapping } : {}) }
  } else {
    const rows = input.source.rows
    if (!Array.isArray(rows) || rows.length < 1) throw new ExecutionInputError('Give at least one row')
    const max = input.mode === 'test' ? TEST_MAX : ROWS_MAX
    if (rows.length > max) throw new ExecutionInputError(input.mode === 'test' ? `A test takes 1 to ${TEST_MAX} rows` : `At most ${ROWS_MAX} rows; use a list for more`)
    inputs = await checkRows(rows.map(r => flatten(r && typeof r === 'object' ? r : {})), schema, { dry: !!input.dry, test: input.mode === 'test', settings: wf.settings })
    // A production start by hand of an advertising call: every number cleared, else refused here with its row.
    if (input.mode === 'production') {
      const gate = await import('./dnd-gate')
      if (await gate.hasAdvertisingCall(graph)) clearTicked = await gate.checkStartNumbers(inputs, schema.subject, input.dnd ?? [], wf.settings, actor)
    }
    source = { kind: 'rows' }
    total = inputs.length
  }

  const now = new Date()
  let at = now
  if (input.schedule?.at) {
    at = new Date(input.schedule.at)
    if (Number.isNaN(at.getTime())) throw new ExecutionInputError('schedule.at is not a date')
  }
  const repeat = input.schedule?.repeat ?? null
  if (repeat && input.mode === 'test') throw new ExecutionInputError('A test runs once; repeat is for production')
  if (repeat && repeat !== 'daily' && repeat !== 'weekly') throw new ExecutionInputError('schedule.repeat must be daily or weekly')

  // A draft test runs a frozen copy of the draft (it must validate), made only once the rows are fine.
  const versionId = input.draft ? (await snapshotDraftForTest(wf.id, actor)).versionId : wf.current_version_id
  if (clearTicked) await clearTicked()
  const ins = await outreachPool().query(
    `INSERT INTO workflow_executions (workflow_id, version_id, mode, source, inputs, total, scheduled_at, repeat, created_by, dry)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [wf.id, versionId, input.mode, JSON.stringify(source), JSON.stringify(inputs), total, at, repeat, actor.label, !!input.dry]
  )
  const id = ins.rows[0].id as string
  await recordEvent(null, 'execution_created', { actor: actor.label, data: { executionId: id, workflowId: wf.id, mode: input.mode, dry: !!input.dry, draft: !!input.draft, source: source.kind, total, scheduledAt: at.toISOString(), repeat } }).catch(() => {})

  // A test due now starts in the request (at most 5 rows), its runs advancing at once.
  if (input.mode === 'test' && at.getTime() <= now.getTime()) {
    await processExecution(id, now, true).catch(e => console.error('[executions] immediate start failed:', (e as Error)?.message))
    await refreshExecution(id).catch(() => {})
  }
  return (await fetchExecution(id))!
}

// ---- starting ----

export interface BatchSummary {
  started: number
  skipped: number
  finishedStarting: boolean
}

/**
 * Creates up to BATCH runs of one execution under its row lock (a concurrent tick skips it). Every subject that was
 * tried counts as started; one that could not start (an open run of this workflow, opted out, a bad number) is skipped.
 * When everyone has been started the execution is `running` and a repeat inserts its next occurrence.
 */
async function processExecution(id: string, now: Date, advance: boolean): Promise<BatchSummary | null> {
  const r = await startBatch(id, now)
  // Driven after the batch commits, not under the execution's lock (it held a pool connection a node could need).
  if (r && advance) {
    const { advanceRun } = await import('./engine')
    for (const runId of r.runIds) await advanceRun(runId).catch(e => console.error('[executions] first advance failed:', (e as Error)?.message))
  }
  return r?.sum ?? null
}

async function startBatch(id: string, now: Date): Promise<{ sum: BatchSummary; runIds: string[] } | null> {
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    // NO KEY UPDATE, not UPDATE: each run is inserted on another connection with a foreign key to this row, and its
    // key-share check would wait behind a FOR UPDATE lock held here until this transaction ends (it never would).
    const locked = await client.query(
      `SELECT * FROM workflow_executions WHERE id = $1 AND status IN ('scheduled', 'starting') AND scheduled_at <= $2 FOR NO KEY UPDATE SKIP LOCKED`,
      [id, now]
    )
    const e = locked.rows[0]
    if (!e) {
      await client.query('ROLLBACK')
      return null
    }
    const wf = await getWorkflowRow(e.workflow_id)
    const versionId = (e.version_id as string | null) ?? wf?.current_version_id ?? null
    if (!wf || !versionId) {
      await client.query(`UPDATE workflow_executions SET status = 'failed', error = $2, finished_at = now() WHERE id = $1`, [id, wf ? 'The workflow is not published' : 'The workflow was archived or deleted'])
      await client.query('COMMIT')
      return { sum: { started: 0, skipped: 0, finishedStarting: true }, runIds: [] }
    }
    const source = e.source as { kind: string; listId?: string; mapping?: Record<string, string> }
    const graph = (await getVersion(versionId))?.graph ?? wf.draft_graph
    const schema = { inputs: workflowInputs(graph), subject: subjectInput(graph) }
    const startedSoFar = Number(e.started)
    const sum: BatchSummary = { started: 0, skipped: 0, finishedStarting: false }
    let cursor: string | null = e.cursor ?? null
    let tried = 0
    const runIds: string[] = []
    // Why a row did not start, kept on the execution.
    const skips: ExecutionSkip[] = []
    const skip = (row: number, reason: string, label?: string) => {
      sum.skipped++
      skips.push({ row, reason: reason.slice(0, 200), ...(label ? { label } : {}) })
    }

    const start = async (n: number, subject: RunSubjectInput, triggerData: Record<string, unknown>, label?: string) => {
      // A test runs the version it was made on (a draft test has no published one); production takes the one published when it starts.
      const r = await startRun({ workflowId: wf.id, subject, source: 'manual', sourceRef: `exec:${id}:${n}`, triggerData, advance: false, executionId: id, isTest: e.mode === 'test', dry: !!e.dry, ...(e.mode === 'test' ? { versionId } : {}) })
      if ('run' in r) {
        sum.started++
        runIds.push(r.run.id)
      }
      else skip(n, r.skipped, label)
    }
    const subjectOf = (data: Record<string, unknown>): { subject: RunSubjectInput; label?: string } => {
      const phone = schema.subject ? text(data[schema.subject]) : ''
      if (!phone) return { subject: { type: 'none' } }
      const display: RecipientDisplay = {}
      for (const [k, v] of [['business_name', data.business_name], ['name', data.owner_name || data.name], ['category', data.category], ['city', data.city], ['language', data.language]] as const) {
        if (text(v)) display[k] = text(v)
      }
      return { subject: { type: 'phone', phone, display }, label: maskPhone(phone) }
    }

    if (source.kind === 'list' && source.listId) {
      const page = await client.query(
        `SELECT id, phone, business_name, owner_name, category, city, address, source, language, extra FROM outreach_contacts WHERE list_id = $1 AND ($2::uuid IS NULL OR id > $2::uuid) ORDER BY id LIMIT ${BATCH}`,
        [source.listId, cursor]
      )
      for (const row of page.rows as Record<string, unknown>[]) {
        const n = startedSoFar + tried
        await (async () => {
          const raw: Record<string, unknown> = {}
          const base = { ...Object.fromEntries(LIST_COLUMNS.map(c => [c, row[c]])), ...((row.extra as Record<string, unknown> | null) ?? {}) }
          for (const [k, v] of Object.entries(base)) if (v !== null && v !== undefined && v !== '') raw[k] = v
          for (const [name, col] of Object.entries(source.mapping ?? {})) if (base[col] !== null && base[col] !== undefined && base[col] !== '') raw[name] = base[col]
          const { data, problems } = coerceRow(schema.inputs, raw)
          const { subject, label } = subjectOf(data)
          if (problems.length) return skip(n, `invalid: ${problems.map(p => `${p.field} ${p.message}`).join('; ')}`.slice(0, 200), label)
          await start(n, subject, data, label)
        })().catch(err => skip(n, `error: ${(err as Error)?.message ?? 'failed'}`))
        tried++
        cursor = row.id as string
      }
      sum.finishedStarting = page.rows.length < BATCH
    } else {
      const rows = ((e.inputs ?? []) as Record<string, unknown>[]).slice(startedSoFar, startedSoFar + BATCH)
      for (const row of rows) {
        const n = startedSoFar + tried
        const { subject, label } = subjectOf(row)
        await start(n, subject, row, label).catch(err => skip(n, `invalid: ${(err as Error)?.message ?? 'the row could not be used'}`, label))
        tried++
      }
    }

    const started = startedSoFar + tried
    const done = sum.finishedStarting || started >= Number(e.total)
    sum.finishedStarting = done
    const total = done ? started : Number(e.total)
    const allSkips = [...(Array.isArray(e.skipped) ? e.skipped : []), ...skips].slice(0, MAX_SKIPS)
    const skippedCount = Number(e.skipped_count ?? 0) + skips.length
    const nobody = done && skippedCount >= started && started > 0
    const error = nobody ? `No run started: ${summarizeSkips(allSkips)}` : null
    await client.query(
      `UPDATE workflow_executions SET started = $2, total = $3, cursor = $4, status = $5, started_at = COALESCE(started_at, now()), skipped = $6, skipped_count = $7,
              error = COALESCE($8, error), finished_at = CASE WHEN $8::text IS NULL THEN finished_at ELSE now() END WHERE id = $1`,
      [id, started, total, cursor, nobody ? 'failed' : done ? 'running' : 'starting', JSON.stringify(allSkips), skippedCount, error]
    )
    if (done && e.repeat) await insertNextOccurrence(client, e, now)
    await client.query('COMMIT')
    if (startedSoFar === 0) await recordEvent(null, 'execution_started', { actor: 'executions', data: { executionId: id, workflowId: wf.id, mode: e.mode } }).catch(() => {})
    return { sum, runIds }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

const SKIP_WORDS: Record<string, string> = {
  duplicate_or_open: 'already has an open run of this workflow',
  already_running: 'already has an open run of this workflow',
  opted_out: 'opted out or suppressed',
  bad_phone: 'not a valid phone number',
  not_test_number: "not one of the program's test numbers",
  no_contact: 'contact not found',
  not_published: 'the workflow is not published',
  not_active: 'the workflow is paused',
  not_found: 'the workflow was not found',
  no_trigger: 'the published version has no trigger',
  node_missing: 'the start step is not in the published version',
  unsupported_subject: 'not a subject this workflow can run for',
}

/** "2 already have an open run of this workflow; 1 invalid: ..." */
export function summarizeSkips(skips: ExecutionSkip[]): string {
  const by = new Map<string, number>()
  for (const s of skips) {
    const k = SKIP_WORDS[s.reason] ?? s.reason
    by.set(k, (by.get(k) ?? 0) + 1)
  }
  return [...by].map(([k, n]) => `${n} ${k}`).join('; ').slice(0, 500) || 'every subject was skipped'
}

/** Same workflow, mode, source and inputs, a day or a week after this one; never twice for the same time. */
async function insertNextOccurrence(client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }, e: any, now: Date): Promise<void> {
  const step = (e.repeat === 'weekly' ? 7 : 1) * DAY_MS
  let next = new Date(new Date(e.scheduled_at).getTime() + step)
  while (next.getTime() <= now.getTime()) next = new Date(next.getTime() + step)
  const parentId = e.parent_id ?? e.id
  const source = e.source as { kind: string; listId?: string }
  const total = source.kind === 'list' ? Number((await client.query(`SELECT count(*)::int AS n FROM outreach_contacts WHERE list_id = $1`, [source.listId])).rows[0]?.n ?? 0) : e.total
  if (total < 1) return
  const dup = await client.query(`SELECT 1 FROM workflow_executions WHERE parent_id = $1 AND scheduled_at = $2 LIMIT 1`, [parentId, next])
  if (dup.rows.length) return
  const r = await client.query(
    `INSERT INTO workflow_executions (workflow_id, version_id, mode, source, inputs, total, scheduled_at, repeat, parent_id, created_by, dry)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [e.workflow_id, e.version_id, e.mode, JSON.stringify(e.source), JSON.stringify(e.inputs ?? []), total, next, e.repeat, parentId, e.created_by, !!e.dry]
  )
  await recordEvent(null, 'execution_repeat_scheduled', { actor: 'executions', data: { executionId: r.rows[0].id, parentId, workflowId: e.workflow_id, scheduledAt: next.toISOString() } }, client as never).catch(() => {})
}

/** running → completed once none of its runs is running or waiting. */
async function refreshExecution(id: string): Promise<void> {
  const r = await outreachPool().query(
    `UPDATE workflow_executions e SET status = 'completed', finished_at = now()
      WHERE e.id = $1 AND e.status = 'running'
        AND NOT EXISTS (SELECT 1 FROM workflow_runs r WHERE r.execution_id = e.id AND r.status IN ('running', 'waiting')) RETURNING e.id, e.workflow_id`,
    [id]
  )
  if (r.rows[0]) await recordEvent(null, 'execution_completed', { actor: 'executions', data: { executionId: id, workflowId: r.rows[0].workflow_id } }).catch(() => {})
}

export interface DueExecutions {
  picked: number
  started: number
  skipped: number
  completed: number
  failed: number
}

/**
 * The cron's executions step: each scheduled or still-starting execution that is due gets up to BATCH runs created
 * (its row locked meanwhile), then every running execution with no open run is completed. Runs are left to the
 * engine's tick to advance.
 */
export async function startDueExecutions(now: Date = new Date(), o: { stop?: () => boolean } = {}): Promise<DueExecutions> {
  const sum: DueExecutions = { picked: 0, started: 0, skipped: 0, completed: 0, failed: 0 }
  const pool = outreachPool()
  const due = await pool.query(`SELECT id FROM workflow_executions WHERE status IN ('scheduled', 'starting') AND scheduled_at <= $1 ORDER BY scheduled_at LIMIT ${DUE_PER_TICK}`, [now])
  for (const { id } of (due.rows ?? []) as { id: string }[]) {
    if (o.stop?.()) break
    try {
      const b = await processExecution(id, now, false)
      if (!b) continue
      sum.picked++
      sum.started += b.started
      sum.skipped += b.skipped
    } catch (e) {
      sum.failed++
      console.error(`[executions] ${id} failed:`, (e as Error)?.message)
    }
  }
  const done = await pool.query(
    `UPDATE workflow_executions e SET status = 'completed', finished_at = now()
      WHERE e.status = 'running' AND NOT EXISTS (SELECT 1 FROM workflow_runs r WHERE r.execution_id = e.id AND r.status IN ('running', 'waiting')) RETURNING e.id, e.workflow_id`
  )
  sum.completed = done.rows?.length ?? 0
  for (const r of (done.rows ?? []) as { id: string; workflow_id: string }[]) {
    await recordEvent(null, 'execution_completed', { actor: 'executions', data: { executionId: r.id, workflowId: r.workflow_id } }).catch(() => {})
  }
  return sum
}

// ---- reading and cancelling ----

export async function listExecutions(f: { workflowId?: string; status?: ExecutionStatus; limit?: number; before?: string } = {}): Promise<ExecutionRow[]> {
  const params: unknown[] = []
  const where: string[] = []
  if (f.workflowId) {
    params.push(f.workflowId)
    where.push(`e.workflow_id = $${params.length}`)
  }
  if (f.status) {
    params.push(f.status)
    where.push(`e.status = $${params.length}`)
  }
  if (f.before && !Number.isNaN(Date.parse(f.before))) {
    params.push(new Date(f.before))
    where.push(`e.created_at < $${params.length}`)
  }
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200)
  const r = await outreachPool().query(`${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY e.created_at DESC, e.id LIMIT ${limit}`, params)
  return r.rows.map(toExecution)
}

/** The execution, its newest 200 runs (the shape listRuns returns) and how many runs it has in all. */
export async function getExecution(id: string): Promise<{ execution: ExecutionRow; runs: WorkflowRunListRow[]; runsTotal: number } | null> {
  await refreshExecution(id).catch(() => {})
  const execution = await fetchExecution(id)
  if (!execution) return null
  const [runs, n] = await Promise.all([listRuns(execution.workflowId, { executionId: id, limit: 200 }), outreachPool().query(`SELECT count(*)::int AS n FROM workflow_runs WHERE execution_id = $1`, [id])])
  return { execution, runs, runsTotal: Number(n.rows[0]?.n ?? 0) }
}

/** Starts the same execution again: same workflow, mode, dry and rows, due now, no repeat. */
export async function againExecution(id: string, actor: WorkflowActor): Promise<ExecutionRow> {
  const r = await outreachPool().query(`SELECT workflow_id, mode, dry, source, inputs, (SELECT v.version FROM workflow_versions v WHERE v.id = version_id) AS version FROM workflow_executions WHERE id = $1`, [id])
  const e = r.rows[0]
  if (!e) throw new WorkflowError('Execution not found', 404)
  const src = (e.source ?? {}) as { kind?: string; listId?: string; mapping?: Record<string, string> }
  const source: ExecutionSourceInput = src.kind === 'list' && src.listId ? { kind: 'list', listId: src.listId, ...(src.mapping ? { mapping: src.mapping } : {}) } : { kind: 'rows', rows: (e.inputs ?? []) as Record<string, unknown>[] }
  // A test of a draft goes again on the draft as it is now.
  return createExecution({ workflowId: e.workflow_id, mode: e.mode, dry: !!e.dry, draft: e.version != null && Number(e.version) < 0, source }, actor)
}

/** Stops an execution that has not finished: its open runs are cancelled, its repeat (and the next occurrences waiting) stop. Null when it was already over. */
export async function cancelExecution(id: string, actor: WorkflowActor): Promise<ExecutionRow | null> {
  const pool = outreachPool()
  const r = await pool.query(
    `UPDATE workflow_executions SET status = 'cancelled', repeat = NULL, finished_at = now() WHERE id = $1 AND status IN ('scheduled', 'starting', 'running') RETURNING id, workflow_id, parent_id`,
    [id]
  )
  const row = r.rows[0]
  if (!row) return null
  const open = await pool.query(`SELECT id FROM workflow_runs WHERE execution_id = $1 AND status IN ('running', 'waiting')`, [id])
  for (const { id: runId } of (open.rows ?? []) as { id: string }[]) await cancelRun(runId, actor).catch(() => {})
  // The series: occurrences not yet started are cancelled with it.
  await pool.query(
    `UPDATE workflow_executions SET status = 'cancelled', repeat = NULL, finished_at = now() WHERE status = 'scheduled' AND id <> $1 AND repeat IS NOT NULL AND COALESCE(parent_id, id) = $2`,
    [id, row.parent_id ?? id]
  )
  await recordEvent(null, 'execution_cancelled', { actor: actor.label, data: { executionId: id, workflowId: row.workflow_id } }).catch(() => {})
  return fetchExecution(id)
}

/**
 * Deletes an execution with what it holds: it is cancelled first (open runs stopped, no more rows started), then its
 * runs (steps, logs and branches go with them), its repeat's occurrences not started yet and the execution itself.
 * Null when there is no such execution.
 */
export async function deleteExecution(id: string, actor: WorkflowActor): Promise<{ runs: number; occurrences: number } | null> {
  const pool = outreachPool()
  if (!(await pool.query(`SELECT 1 FROM workflow_executions WHERE id = $1`, [id])).rows[0]) return null
  await cancelExecution(id, actor)
  const open = await pool.query(`SELECT id FROM workflow_runs WHERE execution_id = $1 AND status IN ('running', 'waiting')`, [id])
  for (const { id: runId } of (open.rows ?? []) as { id: string }[]) await cancelRun(runId, actor).catch(() => {})
  const client = await pool.connect()
  let out: { runs: number; occurrences: number; workflowId: string }
  try {
    await client.query('BEGIN')
    const e = (await client.query(`SELECT id, workflow_id, parent_id FROM workflow_executions WHERE id = $1 FOR UPDATE`, [id])).rows[0]
    if (!e) {
      await client.query('ROLLBACK')
      return null
    }
    const runs = (await deleteRuns(client, `execution_id = $1`, [id])).length
    // Cancel above turned the series' waiting occurrences to cancelled; never started, they hold only the rows.
    const occurrences =
      (
        await client.query(`DELETE FROM workflow_executions WHERE id <> $1 AND COALESCE(parent_id, id) = $2 AND status IN ('scheduled', 'cancelled') AND started = 0`, [
          id,
          e.parent_id ?? id,
        ])
      ).rowCount ?? 0
    await client.query(`DELETE FROM workflow_executions WHERE id = $1`, [id])
    await client.query('COMMIT')
    out = { runs, occurrences, workflowId: e.workflow_id }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
  await recordEvent(null, 'execution_deleted', { actor: actor.label, data: { executionId: id, workflowId: out.workflowId, runs: out.runs, occurrences: out.occurrences } }).catch(() => {})
  return { runs: out.runs, occurrences: out.occurrences }
}
