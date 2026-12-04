import { getAgent } from '../agent/skill/store'
import { maskPhone } from '../agent/guards'
import { contactProgram, SHOWCASE_PROGRAM } from '../agent/jobs'
import { settingsProgram } from '../agent/runtime'
import { getContact } from '../contacts'
import { outreachPool } from '../db'
import { recordEvent } from '../events'
import { validateRow } from '../import'
import { getList } from '../lists'
import { normalizePhone } from '../phone'
import { getProgramState } from '../program-state'
import { isSuppressed, suppressedAmong } from '../suppress'
import { LANGUAGES, type OutreachContact } from '../types'
import { graphAgentIds, triggerNode } from './graph'
import { getVersion, getWorkflowRow, WorkflowError } from './store'
import { templatePaths } from './template'
import { eventFieldList, ownerSubjectFields } from './trigger-inputs'
import {
  type RunAnnotation,
  type WorkflowActor,
  type WorkflowAudience,
  type WorkflowGraph,
  type WorkflowRunRow,
  type WorkflowRunSource,
  type WorkflowRunStatus,
  type WorkflowStepRow,
  type WorkflowSubject,
} from './types'

// Runs: one subject going through one version of a workflow (workflow_runs), and their steps (workflow_steps). The
// engine (engine.ts) advances them; this file creates, reads and cancels them. Only subject_type 'contact' is run
// by the outreach engine for now.

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v))
const isoOrNull = (v: unknown): string | null => (v == null ? null : iso(v))

export function toRun(r: any): WorkflowRunRow {
  return {
    id: r.id,
    workflow_id: r.workflow_id,
    version_id: r.version_id,
    subject_type: r.subject_type,
    subject_id: r.subject_id ?? null,
    status: r.status,
    current_node_id: r.current_node_id ?? null,
    context: r.context ?? { trigger: { kind: 'manual', data: {} }, vars: {}, nodes: {} },
    wait: r.wait ?? null,
    wake_at: isoOrNull(r.wake_at),
    source: r.source,
    source_ref: r.source_ref ?? null,
    outcome: r.outcome ?? null,
    error: r.error ?? null,
    steps: Number(r.steps ?? 0),
    started_at: iso(r.started_at),
    updated_at: iso(r.updated_at),
    finished_at: isoOrNull(r.finished_at),
    execution_id: r.execution_id ?? null,
    is_test: !!r.is_test,
    is_dry: !!r.is_dry,
    parent_run_id: r.parent_run_id ?? null,
    admitted_at: isoOrNull(r.admitted_at),
    ...(r.annotation ? { annotation: r.annotation } : {}),
    ...(r.meta ? { meta: r.meta } : {}),
  }
}

export function toStep(r: any): WorkflowStepRow {
  return {
    id: String(r.id),
    run_id: r.run_id,
    node_id: r.node_id,
    node_type: r.node_type,
    status: r.status,
    port: r.port ?? null,
    input: r.input ?? null,
    output: r.output ?? null,
    error: r.error ?? null,
    started_at: iso(r.started_at),
    finished_at: isoOrNull(r.finished_at),
    seq: r.seq == null ? null : Number(r.seq),
    attempt: Number(r.attempt ?? 1),
  }
}

export const stopped = async (c: Pick<OutreachContact, 'status' | 'opted_out_at' | 'phone'>) => !!c.opted_out_at || c.status === 'opted_out' || c.status === 'suppressed' || (await isSuppressed(c.phone))

// ---- contacts ----

export interface WorkflowContactInput {
  phone: string
  name?: string | null
  businessName?: string | null
  /** Extra fields: category, city, address, language and owner_name fill their columns; the rest is kept in extra. */
  extra?: Record<string, unknown>
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

/**
 * The contact a run is about, made or reused on (program, phone). A lead goes through the row normaliser the list
 * import uses (phone, DND, language, extra); a shopper is a name and a number. A new lead starts as 'new', so the
 * legacy dialler (which only takes queued contacts) leaves it alone.
 */
export async function upsertWorkflowContact(audience: WorkflowAudience, input: WorkflowContactInput): Promise<OutreachContact> {
  if (audience === 'owner') {
    // An owner subject is (store, owner): the tenant and owner in the row's extra; the number is the owner's verified phone.
    const { resolveOwnerContact, OWNER_REFUSAL_TEXT } = await import('../owners/contacts')
    const r = await resolveOwnerContact({ tenant: input.extra?.tenant, owner: input.extra?.owner, phone: input.phone })
    if (!r.ok) throw new WorkflowError(OWNER_REFUSAL_TEXT[r.reason])
    return r.contact
  }
  const phone = normalizePhone(input.phone)
  if (!phone) throw new WorkflowError(`Not a valid Indian mobile number: ${text(input.phone) || '(blank)'}`)
  const pool = outreachPool()
  const name = text(input.name) || null
  if (audience === 'shopper') {
    const r = await pool.query(
      `INSERT INTO outreach_contacts (program, phone, business_name, kind, owner_name, language, source, status)
       VALUES ($1, $2, NULL, 'shopper', $3, $4, 'workflow', 'queued')
       ON CONFLICT (program, phone) DO UPDATE SET
         owner_name = COALESCE(EXCLUDED.owner_name, outreach_contacts.owner_name),
         language = COALESCE(EXCLUDED.language, outreach_contacts.language), updated_at = now()
       RETURNING *`,
      [contactProgram('shopper'), phone, name, (LANGUAGES as readonly string[]).includes(text(input.extra?.language)) ? text(input.extra?.language) : null]
    )
    return r.rows[0]
  }
  const values: Record<string, string> = { phone, business_name: text(input.businessName) || name || phone, source: text(input.extra?.source) || 'workflow' }
  if (name) values.owner_name = name
  for (const [k, v] of Object.entries(input.extra ?? {})) {
    const t = text(v)
    if (t && !(k in values)) values[k.toLowerCase().replace(/[\s-]+/g, '_')] = t
  }
  const checked = validateRow(1, values, await suppressedAmong([phone]))
  if (!checked.ok) throw new WorkflowError(checked.rejection.reason)
  const c = checked.contact
  const r = await pool.query(
    `INSERT INTO outreach_contacts (program, phone, business_name, kind, owner_name, category, city, address, language, source, extra, dnd_status, status)
     VALUES ($1, $2, $3, 'lead', $4, $5, $6, $7, $8, $9, $10, $11, 'new')
     ON CONFLICT (program, phone) DO UPDATE SET
       business_name = COALESCE(NULLIF($12, ''), outreach_contacts.business_name),
       owner_name = COALESCE(EXCLUDED.owner_name, outreach_contacts.owner_name),
       category = COALESCE(EXCLUDED.category, outreach_contacts.category),
       city = COALESCE(EXCLUDED.city, outreach_contacts.city),
       address = COALESCE(EXCLUDED.address, outreach_contacts.address),
       language = COALESCE(EXCLUDED.language, outreach_contacts.language),
       extra = outreach_contacts.extra || EXCLUDED.extra, updated_at = now()
     RETURNING *`,
    [SHOWCASE_PROGRAM, c.phone, c.business_name, c.owner_name, c.category, c.city, c.address, c.language, c.source, JSON.stringify(c.extra), c.dnd_status, text(input.businessName)]
  )
  return r.rows[0]
}

// ---- starting ----

export interface StartRunInput {
  workflowId: string
  subject: WorkflowSubject
  source: WorkflowRunSource
  /** Dedupes per workflow: a second run with the same ref is skipped. */
  sourceRef?: string | null
  triggerData?: Record<string, unknown>
  /** Run the first steps now (default). Bulk starts pass false and leave them to the cron's next tick. */
  advance?: boolean
  /** The execution starting it: the run is linked to it, and a published workflow need not be active. */
  executionId?: string
  /** Started by a test execution: pinned outputs replace their nodes. */
  isTest?: boolean
  /** A dry run: sends nothing, may use any contact, never counts for limits or flow.dedupe. */
  dry?: boolean
  /** A re-run: the run it repeats, the version to use (else the published one), where to start and what it already knows. */
  parentRunId?: string
  versionId?: string
  startNodeId?: string
  context?: { vars?: Record<string, unknown>; nodes?: Record<string, unknown> }
}

export type StartRunResult = { run: WorkflowRunRow } | { skipped: string }

/**
 * A run of the workflow's published version for one contact. Needs an active workflow; a test run (source 'test')
 * also works on a published workflow that is not active, and only for the program's test numbers.
 */
export async function startRun(input: StartRunInput): Promise<StartRunResult> {
  // A contact run is about one contact; a 'none' run (schedules, webhooks without a phone) has no subject at all.
  const none = input.subject.type === 'none'
  if (!none && (input.subject.type !== 'contact' || !input.subject.id)) return { skipped: 'unsupported_subject' }
  const wf = await getWorkflowRow(input.workflowId)
  if (!wf || wf.scope !== 'outreach') return { skipped: 'not_found' }
  const test = input.source === 'test'
  if (!wf.current_version_id) return { skipped: 'not_published' }
  if (!test && !input.executionId && !input.parentRunId && wf.status !== 'active') return { skipped: 'not_active' }
  const version = await getVersion(input.versionId ?? wf.current_version_id)
  if (!version || (input.versionId && version.workflow_id !== wf.id)) return { skipped: 'not_published' }
  const contact = none ? null : await getContact(input.subject.id!)
  if (!none && !contact) return { skipped: 'no_contact' }
  if (contact && wf.audience && (contact.kind ?? 'lead') !== wf.audience) return { skipped: 'wrong_audience' }
  if (contact && !input.dry && (await stopped(contact))) return { skipped: 'opted_out' }
  if (contact && test && !input.dry) {
    const state = await getProgramState(settingsProgram(contact)).catch(() => null)
    if (!(state?.test_numbers ?? []).includes(contact.phone)) return { skipped: 'not_test_number' }
  }
  const trigger = triggerNode(version.graph)
  if (!trigger) return { skipped: 'no_trigger' }
  const start = input.startNodeId ?? trigger.id
  if (!version.graph.nodes.some(n => n.id === start)) return { skipped: 'node_missing' }
  const context = { trigger: { kind: trigger.type, data: input.triggerData ?? {} }, vars: input.context?.vars ?? {}, nodes: input.context?.nodes ?? {} }
  const r = await outreachPool().query(
    `INSERT INTO workflow_runs (workflow_id, version_id, subject_type, subject_id, current_node_id, context, source, source_ref, execution_id, is_test, parent_run_id, is_dry)
     VALUES ($1, $2, CASE WHEN $3::text IS NULL THEN 'none' ELSE 'contact' END, $3::text, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT DO NOTHING RETURNING *`,
    [wf.id, version.id, contact?.id ?? null, start, JSON.stringify(context), input.source, input.sourceRef ?? null, input.executionId ?? null, !!input.isTest, input.parentRunId ?? null, !!input.dry]
  )
  if (!r.rows[0]) return { skipped: input.sourceRef ? 'duplicate_or_open' : 'already_running' }
  const run = toRun(r.rows[0])
  if (contact) await recordEvent(contact.id, 'workflow_run_started', { actor: `workflow:${wf.id}`, data: { runId: run.id, workflowId: wf.id, source: input.source } }).catch(() => {})
  const { logRunEvent } = await import('./run-log')
  await logRunEvent(run.id, wf.id, {
    kind: 'run',
    message: input.parentRunId ? `Re-run of ${input.parentRunId}${input.startNodeId ? ` from ${input.startNodeId}` : ''}` : 'Run started',
    data: { source: input.source, version: version.version, test: !!input.isTest, dry: !!input.dry, executionId: input.executionId ?? null, trigger: input.triggerData ?? {} },
  })
  if (input.advance !== false) {
    const { advanceRun } = await import('./engine')
    await advanceRun(run.id).catch(e => console.error('[workflow] first advance failed:', (e as Error)?.message))
  }
  return { run }
}

export interface BulkStartResult {
  started: number
  skipped: { contactId: string; reason: string }[]
}

const MAX_BULK = 5000

export async function startRunsForContacts(workflowId: string, contactIds: string[], actor: WorkflowActor): Promise<BulkStartResult> {
  void actor
  const out: BulkStartResult = { started: 0, skipped: [] }
  for (const contactId of [...new Set(contactIds)].slice(0, MAX_BULK)) {
    const r = await startRun({ workflowId, subject: { type: 'contact', id: contactId }, source: 'manual', advance: false })
    if ('run' in r) out.started++
    else out.skipped.push({ contactId, reason: r.skipped })
  }
  return out
}

/** A run for every contact on the list that has none from it yet (sourceRef list:<list>:<contact>). */
export async function startRunsForList(workflowId: string, listId: string, actor: WorkflowActor): Promise<BulkStartResult> {
  void actor
  const rows = await outreachPool().query(`SELECT id FROM outreach_contacts WHERE list_id = $1 ORDER BY created_at LIMIT ${MAX_BULK}`, [listId])
  const out: BulkStartResult = { started: 0, skipped: [] }
  for (const { id } of rows.rows as { id: string }[]) {
    const r = await startRun({ workflowId, subject: { type: 'contact', id }, source: 'manual', sourceRef: `list:${listId}:${id}`, advance: false })
    if ('run' in r) out.started++
    else out.skipped.push({ contactId: id, reason: r.skipped })
  }
  return out
}

// ---- reading and cancelling ----

export interface RunSubjectView {
  type: string
  id: string | null
  label: string
}

export type WorkflowRunListRow = WorkflowRunRow & { subject: RunSubjectView; contact?: { id: string; name: string | null; phone: string } }

const contactLabel = (c: { owner_name: string | null; business_name: string | null; phone: string }) => c.owner_name || c.business_name || maskPhone(c.phone)

/** Newest first; `before` is the started_at of the last row of the previous page. */
export async function listRuns(workflowId: string, f: { status?: WorkflowRunStatus; limit?: number; before?: string; executionId?: string } = {}): Promise<WorkflowRunListRow[]> {
  const params: unknown[] = [workflowId]
  const where = ['r.workflow_id = $1']
  if (f.status) {
    params.push(f.status)
    where.push(`r.status = $${params.length}`)
  }
  if (f.executionId) {
    params.push(f.executionId)
    where.push(`r.execution_id = $${params.length}`)
  }
  if (f.before && !Number.isNaN(Date.parse(f.before))) {
    params.push(new Date(f.before))
    where.push(`r.started_at < $${params.length}`)
  }
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200)
  const r = await outreachPool().query(
    `SELECT r.*, c.owner_name, c.business_name, c.phone FROM workflow_runs r
       LEFT JOIN outreach_contacts c ON r.subject_type = 'contact' AND c.id::text = r.subject_id
      WHERE ${where.join(' AND ')} ORDER BY r.started_at DESC, r.id LIMIT ${limit}`,
    params
  )
  return r.rows.map((x: any) => {
    const run = toRun(x)
    const has = x.phone != null
    return {
      ...run,
      subject: { type: run.subject_type, id: run.subject_id, label: has ? contactLabel(x) : run.subject_id ?? 'none' },
      ...(has ? { contact: { id: run.subject_id!, name: x.owner_name ?? x.business_name ?? null, phone: maskPhone(x.phone) } } : {}),
    }
  })
}

export interface RunDetail {
  run: WorkflowRunRow
  steps: WorkflowStepRow[]
  subject: RunSubjectView
  /** Only when the subject is a contact; the phone is masked. */
  contact?: { id: string; name: string | null; phone: string; status: string; kind: string }
  /** The workflow and the version the run used (its graph), and the version published now. */
  workflow?: { id: string; name: string; audience: string | null; version: number; graph: WorkflowGraph; currentVersion: number | null }
  execution?: { id: string; mode: string; status: string } | null
  parent?: { id: string; status: string; started_at: string } | null
  reruns?: { id: string; status: string; started_at: string }[]
}

export async function getRun(runId: string): Promise<RunDetail | null> {
  const pool = outreachPool()
  const r = await pool.query(`SELECT * FROM workflow_runs WHERE id = $1`, [runId])
  if (!r.rows[0]) return null
  const run = toRun(r.rows[0])
  const steps = await pool.query(`SELECT * FROM workflow_steps WHERE run_id = $1 ORDER BY id`, [runId])
  const out: RunDetail = { run, steps: steps.rows.map(toStep), subject: { type: run.subject_type, id: run.subject_id, label: run.subject_id ?? 'none' } }
  if (run.subject_type === 'contact' && run.subject_id) {
    const c = await getContact(run.subject_id)
    if (c) {
      out.contact = { id: c.id, name: c.owner_name ?? c.business_name ?? null, phone: maskPhone(c.phone), status: c.status, kind: c.kind ?? 'lead' }
      out.subject.label = contactLabel(c)
    }
  }
  try {
    const [wf, version] = await Promise.all([getWorkflowRow(run.workflow_id), getVersion(run.version_id)])
    if (wf && version) {
      const current = wf.current_version_id && wf.current_version_id !== version.id ? await getVersion(wf.current_version_id) : version
      out.workflow = { id: wf.id, name: wf.name, audience: wf.audience ?? null, version: version.version, graph: version.graph, currentVersion: current?.version ?? null }
    }
    const rel = await pool.query(
      `SELECT 'execution' AS rel, e.id, e.mode, e.status, NULL::timestamptz AS started_at FROM workflow_executions e WHERE e.id = $2
       UNION ALL SELECT 'parent', p.id, NULL, p.status, p.started_at FROM workflow_runs p WHERE p.id = $3
       UNION ALL SELECT 'rerun', c.id, NULL, c.status, c.started_at FROM workflow_runs c WHERE c.parent_run_id = $1
       ORDER BY started_at NULLS FIRST LIMIT 52`,
      [runId, run.execution_id, run.parent_run_id]
    )
    out.execution = null
    out.parent = null
    out.reruns = []
    for (const x of (rel?.rows ?? []) as any[]) {
      if (x.rel === 'execution') out.execution = { id: x.id, mode: x.mode, status: x.status }
      else if (x.rel === 'parent') out.parent = { id: x.id, status: x.status, started_at: iso(x.started_at) }
      else out.reruns.push({ id: x.id, status: x.status, started_at: iso(x.started_at) })
    }
  } catch {
    /* the extras are for the run page; the run itself is enough */
  }
  return out
}

// ---- searching every workflow's runs ----

export interface RunSearchFilters {
  workflowId?: string
  status?: WorkflowRunStatus
  source?: WorkflowRunSource
  test?: boolean
  executionId?: string
  /** started_at range, ISO. */
  from?: string
  to?: string
  /** Contact name or business, the last digits of the number, a run id, the error or the outcome. */
  q?: string
  /** started_at of the last row of the previous page. */
  before?: string
  limit?: number
  /** WP3.4: a run that has a step at this node; one that failed at this node (and, with errorCode, with that error); error text. */
  node?: string
  failedNode?: string
  errorCode?: string
  error?: string
  /** An annotation tag. */
  tag?: string
  /** meta.<key>=<value>; an empty value matches any run that has the key. */
  metaKey?: string
  metaValue?: string
  /** true: dry runs only; false: no dry runs. */
  dry?: boolean
}

export type RunSearchRow = WorkflowRunListRow & { workflow_name: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const escapeLike = (v: string) => v.replace(/[%_\\]/g, m => '\\' + m)

/** The WHERE clauses of a run filter (workflows w and runs r joined, contacts c left-joined); pushes its values to `params`. */
function runWhere(f: RunSearchFilters, params: unknown[]): string[] {
  const where: string[] = [`w.scope = 'outreach'`]
  const add = (sql: string, v: unknown) => {
    params.push(v)
    where.push(sql.replace('?', `$${params.length}`))
  }
  if (f.workflowId) add('r.workflow_id = ?', f.workflowId)
  if (f.status) add('r.status = ?', f.status)
  if (f.source) add('r.source = ?', f.source)
  if (f.test !== undefined) add('r.is_test = ?', f.test)
  if (f.executionId) add('r.execution_id = ?', f.executionId)
  if (f.from && !Number.isNaN(Date.parse(f.from))) add('r.started_at >= ?', new Date(f.from))
  if (f.to && !Number.isNaN(Date.parse(f.to))) add('r.started_at <= ?', new Date(f.to))
  if (f.before && !Number.isNaN(Date.parse(f.before))) add('r.started_at < ?', new Date(f.before))
  if (f.dry !== undefined) add('r.is_dry = ?', f.dry)
  if (f.node) add('EXISTS (SELECT 1 FROM workflow_steps s WHERE s.run_id = r.id AND s.node_id = ?)', f.node)
  if (f.failedNode) add(`EXISTS (SELECT 1 FROM workflow_steps s WHERE s.run_id = r.id AND s.node_id = ? AND s.status IN ('error', 'failed'))`, f.failedNode)
  if (f.errorCode) add(`split_part(r.error, ':', 1) = ?`, f.errorCode)
  if (f.error?.trim()) add('r.error ILIKE ?', `%${escapeLike(f.error.trim().slice(0, 100))}%`)
  if (f.tag?.trim()) add(`r.annotation->'tags' @> ?::jsonb`, JSON.stringify([f.tag.trim().toLowerCase().slice(0, TAG_MAX)]))
  if (f.metaKey?.trim()) {
    if (f.metaValue) add('r.meta @> ?::jsonb', JSON.stringify({ [f.metaKey.trim()]: f.metaValue }))
    else add('jsonb_exists(r.meta, ?)', f.metaKey.trim())
  }
  const q = f.q?.trim().slice(0, 100)
  if (q) {
    if (UUID_RE.test(q)) add('r.id = ?', q)
    else {
      params.push(`%${escapeLike(q)}%`)
      const like = `$${params.length}`
      const parts = [`c.owner_name ILIKE ${like}`, `c.business_name ILIKE ${like}`, `r.error ILIKE ${like}`, `r.outcome ILIKE ${like}`]
      const digits = q.replace(/[^0-9]/g, '')
      if (digits.length >= 4) {
        params.push(`%${digits}`)
        parts.push(`c.phone LIKE $${params.length}`)
      }
      where.push(`(${parts.join(' OR ')})`)
    }
  }
  return where
}

export async function searchRuns(f: RunSearchFilters = {}): Promise<RunSearchRow[]> {
  const params: unknown[] = []
  const where = runWhere(f, params)
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200)
  const r = await outreachPool().query(
    `SELECT r.*, w.name AS workflow_name, c.owner_name, c.business_name, c.phone FROM workflow_runs r
       JOIN workflows w ON w.id = r.workflow_id
       LEFT JOIN outreach_contacts c ON r.subject_type = 'contact' AND c.id::text = r.subject_id
      WHERE ${where.join(' AND ')} ORDER BY r.started_at DESC, r.id LIMIT ${limit}`,
    params
  )
  return r.rows.map((x: any) => {
    const run = toRun(x)
    const has = x.phone != null
    return {
      ...run,
      workflow_name: x.workflow_name,
      subject: { type: run.subject_type, id: run.subject_id, label: has ? contactLabel(x) : run.subject_id ?? 'none' },
      ...(has ? { contact: { id: run.subject_id!, name: x.owner_name ?? x.business_name ?? null, phone: maskPhone(x.phone) } } : {}),
    }
  })
}

// ---- re-running ----

export interface RerunOptions {
  /** Start at this node, with what the run knew before it; else from the trigger. */
  fromNodeId?: string
  /** The version the run used (default) or the one published now. */
  version?: 'original' | 'latest'
}

/** A new run for the same subject and trigger data, linked to the original. Refused while the original is open. */
export async function rerunRun(runId: string, actor: WorkflowActor, o: RerunOptions = {}): Promise<StartRunResult> {
  const r = await outreachPool().query(`SELECT * FROM workflow_runs WHERE id = $1`, [runId])
  if (!r.rows[0]) throw new WorkflowError('Run not found', 404)
  const orig = toRun(r.rows[0])
  if (orig.status === 'running' || orig.status === 'waiting') throw new WorkflowError('The run is still open; cancel it first', 409)
  if (orig.subject_type !== 'contact' || !orig.subject_id) throw new WorkflowError('Only contact runs can be re-run', 400)
  const wf = await getWorkflowRow(orig.workflow_id)
  if (!wf) throw new WorkflowError('Workflow not found', 404)
  const versionId = o.version === 'latest' ? wf.current_version_id ?? undefined : orig.version_id
  if (!versionId) throw new WorkflowError('The workflow is not published', 409)
  let context: RerunContext | undefined
  if (o.fromNodeId) {
    const version = await getVersion(versionId)
    if (!version?.graph.nodes.some(n => n.id === o.fromNodeId)) throw new WorkflowError('That node is not in the version', 400)
    context = await priorContext(orig, o.fromNodeId)
  }
  const res = await startRun({
    workflowId: orig.workflow_id,
    subject: { type: 'contact', id: orig.subject_id },
    source: 'manual',
    sourceRef: `rerun:${orig.id}:${Date.now()}`,
    triggerData: orig.context?.trigger?.data ?? {},
    isTest: orig.is_test,
    // A re-run of a dry run stays dry: it must never send.
    dry: !!orig.is_dry,
    parentRunId: orig.id,
    versionId,
    startNodeId: o.fromNodeId,
    context,
  })
  if ('run' in res) await recordEvent(orig.subject_id, 'workflow_run_rerun', { actor: actor.label, data: { runId: res.run.id, of: orig.id, fromNodeId: o.fromNodeId ?? null } }).catch(() => {})
  return res
}

type RerunContext = { vars: Record<string, unknown>; nodes: Record<string, unknown> }

/** Outputs of the nodes that ran before the first step at `nodeId`, and the run's variables (as they ended). */
async function priorContext(orig: WorkflowRunRow, nodeId: string): Promise<RerunContext> {
  const steps = await outreachPool().query(`SELECT node_id FROM workflow_steps WHERE run_id = $1 ORDER BY id`, [orig.id])
  const before = new Set<string>()
  for (const s of steps.rows as { node_id: string }[]) {
    if (s.node_id === nodeId) break
    before.add(s.node_id)
  }
  const nodes = Object.fromEntries(Object.entries(orig.context?.nodes ?? {}).filter(([k]) => before.has(k)))
  return { vars: { ...(orig.context?.vars ?? {}) }, nodes }
}

/** Stops an open run (and the agent job it waits on). Null when it was not open. */
export async function cancelRun(runId: string, actor: WorkflowActor): Promise<WorkflowRunRow | null> {
  const r = await outreachPool().query(
    `UPDATE workflow_runs SET status = 'cancelled', outcome = 'cancelled', wait = NULL, wake_at = NULL, lease_until = NULL, finished_at = now(), updated_at = now()
      WHERE id = $1 AND status IN ('running', 'waiting') RETURNING *, (SELECT wait FROM workflow_runs WHERE id = $1) AS prior_wait`,
    [runId]
  )
  if (!r.rows[0]) return null
  const run = toRun(r.rows[0])
  const jobId = (r.rows[0].prior_wait as { match?: { jobId?: unknown } } | null)?.match?.jobId
  if (typeof jobId === 'string') {
    const { cancelJob } = await import('../agent/jobs')
    await cancelJob(jobId, actor.label, 'workflow_cancelled').catch(() => {})
  }
  if (run.subject_id) await recordEvent(run.subject_id, 'workflow_run_cancelled', { actor: actor.label, data: { runId, workflowId: run.workflow_id } }).catch(() => {})
  const { logRunEvent } = await import('./run-log')
  await logRunEvent(run.id, run.workflow_id, { kind: 'run', level: 'warn', message: `Run cancelled by ${actor.label}`, data: { node: run.current_node_id } }).catch(() => {})
  // A cancelled sub-workflow child tells the parent that waits for it (a failure from its point of view), so the parent
  // does not sit out its timeout. The engine imports this file, hence the late import.
  if (run.source_ref?.startsWith('sub:')) {
    try {
      const { emitWorkflowEvent } = await import('./engine')
      await emitWorkflowEvent({ kind: 'workflow.finished', subjectType: 'contact', subjectId: run.subject_id, data: { runId: run.id, status: 'cancelled', outcome: run.outcome } })
    } catch {}
  }
  return run
}

// ---- what a run needs ----

export interface RunInputField {
  /** Contact fields and trigger data: the key in the test's `contact` / `triggerData`. Agent inputs: the input's name. */
  path: string
  label: string
  required: boolean
  source: 'contact' | 'trigger' | 'agent'
}

const CONTACT_LABELS: Record<string, string> = {
  phone: 'Phone',
  business_name: 'Business name',
  owner_name: 'Owner name',
  name: 'Name',
  source: 'Lead source',
  category: 'Category',
  city: 'City',
  address: 'Address',
  language: 'Language',
}
const CONTACT_FIELDS = new Set(Object.keys(CONTACT_LABELS))

/**
 * What a real run of this workflow carries, so a test can carry the same: the contact fields its source provides and
 * the graph uses, the trigger's data, and the required inputs of every agent a node runs that the node does not fill.
 * Read from the published version, else the draft.
 */
export async function requiredRunInputs(workflowId: string): Promise<{ fields: RunInputField[] }> {
  const wf = await getWorkflowRow(workflowId)
  if (!wf) throw new WorkflowError('Workflow not found', 404)
  const graph: WorkflowGraph = wf.current_version_id ? ((await getVersion(wf.current_version_id))?.graph ?? wf.draft_graph) : wf.draft_graph
  const fields = new Map<string, RunInputField>()
  const add = (f: RunInputField) => {
    const k = `${f.source}:${f.path}`
    const cur = fields.get(k)
    fields.set(k, cur ? { ...cur, required: cur.required || f.required } : f)
  }
  const used = templatePaths(graph.nodes.map(n => n.config))
  const usedContact = [...used].filter(p => p.startsWith('contact.')).map(p => p.split('.')[1])
  const usedTrigger = [...used].filter(p => p.startsWith('trigger.data.')).map(p => p.split('.')[2])

  const contact = (path: string, required: boolean) => add({ path, label: CONTACT_LABELS[path] ?? path, required, source: 'contact' })
  if (wf.audience === 'owner') {
    // A store owner is found from the store (and owner) given, not typed in: no phone or business fields.
    for (const f of ownerSubjectFields()) add({ path: f.key, label: f.label, required: !!f.required, source: 'trigger' })
  } else {
    contact('phone', true)
    if (wf.audience === 'shopper') contact('name', true)
    else {
      contact('business_name', true)
      contact('source', true)
    }
    for (const p of usedContact) if (CONTACT_FIELDS.has(p) && p !== 'name') contact(p, true)
  }

  const trigger = triggerNode(graph)
  if (trigger?.type === 'trigger.event') {
    for (const f of eventFieldList(String(trigger.config?.event ?? ''))) add({ path: f.key, label: f.label, required: !!f.required || usedTrigger.includes(f.key), source: 'trigger' })
  } else if (trigger?.type === 'trigger.list' && typeof trigger.config?.listId === 'string' && trigger.config.listId) {
    const list = await getList(trigger.config.listId).catch(() => null)
    for (const key of Object.keys(list?.mapping ?? {})) if (!CONTACT_FIELDS.has(key)) add({ path: key, label: key, required: true, source: 'trigger' })
  }
  for (const key of usedTrigger) add({ path: key, label: key, required: true, source: 'trigger' })

  for (const id of graphAgentIds(graph)) {
    const nodes = graph.nodes.filter(n => (n.type === 'ai.agent' || n.type === 'call.place') && n.config?.skillId === id)
    if (!nodes.length) continue // a router's or team's slug, not an agent a node was given inputs for
    const agent = await getAgent(id).catch(() => null)
    if (!agent) continue
    for (const [name, spec] of Object.entries(agent.resolved.skill.meta.inputs)) {
      if (!spec.required || spec.role) continue
      const filled = nodes.every(n => {
        const given = (n.config?.inputs ?? {}) as Record<string, unknown>
        return typeof given[name] === 'string' ? given[name] !== '' : given[name] != null
      })
      if (!filled) add({ path: name, label: `${agent.resolved.skill.meta.title}: ${name}`, required: true, source: 'agent' })
    }
  }
  return { fields: [...fields.values()] }
}

// ---- WP3.4: annotations ----

export const NOTE_MAX = 500
export const TAG_MAX = 30
export const TAGS_MAX = 10
const TAG_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._:-]*$/u

/** Notes and tags on a run; both empty clears it. An annotated run is kept past retention. */
export async function setRunAnnotation(runId: string, input: { note?: string | null; tags?: string[] }, actor: WorkflowActor): Promise<RunAnnotation | null> {
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, NOTE_MAX) : ''
  const tags: string[] = []
  for (const raw of input.tags ?? []) {
    const t = String(raw).trim().toLowerCase()
    if (!t) continue
    if (t.length > TAG_MAX || !TAG_RE.test(t)) throw new WorkflowError(`A tag is 1 to ${TAG_MAX} letters, digits, spaces or . _ : -`, 400)
    if (!tags.includes(t)) tags.push(t)
  }
  if (tags.length > TAGS_MAX) throw new WorkflowError(`At most ${TAGS_MAX} tags`, 400)
  const annotation: RunAnnotation | null = note || tags.length ? { ...(note ? { note } : {}), ...(tags.length ? { tags } : {}), by: actor.label, at: new Date().toISOString() } : null
  const r = await outreachPool().query(`UPDATE workflow_runs SET annotation = $2::jsonb WHERE id = $1 RETURNING id`, [runId, annotation ? JSON.stringify(annotation) : null])
  if (!r.rows[0]) throw new WorkflowError('Run not found', 404)
  return annotation
}

// ---- WP3.4: what the run page shows beside the steps ----

export interface RunExtras {
  annotation: RunAnnotation | null
  meta: Record<string, string>
  events: { id: string; kind: string; status: string; attempts: number; created_at: string; delivered_at: string | null; data: unknown }[]
  branches: { id: string; parent_branch_id: string | null; fork_node_id: string; exit: string; node_id: string | null; status: string; created_at: string; finished_at: string | null; steps: { node_id: string; status: string }[] }[]
}

const PHONE_LIKE = /(?<![\w-])\+?\d{10,14}(?![\w-])/g
const maskData = (data: unknown): unknown => {
  const text = JSON.stringify(data ?? {}).replace(PHONE_LIKE, m => maskPhone(m))
  return text.length > 2000 ? text.slice(0, 2000) : JSON.parse(text)
}

/** The run's annotation and meta, its inbox events (phones masked) and its parallel branches with the steps each took. */
export async function getRunExtras(runId: string): Promise<RunExtras | null> {
  const pool = outreachPool()
  const run = await pool.query(`SELECT annotation, meta FROM workflow_runs WHERE id = $1`, [runId])
  if (!run.rows[0]) return null
  const [ev, br, st] = await Promise.all([
    pool.query(`SELECT id, kind, status, attempts, created_at, delivered_at, data FROM workflow_events WHERE run_id = $1 ORDER BY id LIMIT 100`, [runId]),
    pool.query(`SELECT id, parent_branch_id, fork_node_id, exit, node_id, status, created_at, finished_at FROM workflow_run_branches WHERE run_id = $1 ORDER BY created_at, id LIMIT 200`, [runId]),
    pool.query(`SELECT branch_id, node_id, status FROM workflow_steps WHERE run_id = $1 AND branch_id IS NOT NULL ORDER BY id LIMIT 1000`, [runId]),
  ])
  const stepsOf = new Map<string, { node_id: string; status: string }[]>()
  for (const s of st.rows as any[]) stepsOf.set(String(s.branch_id), [...(stepsOf.get(String(s.branch_id)) ?? []), { node_id: s.node_id, status: s.status }])
  return {
    annotation: run.rows[0].annotation ?? null,
    meta: run.rows[0].meta ?? {},
    events: ev.rows.map((e: any) => ({ id: String(e.id), kind: e.kind, status: e.status, attempts: Number(e.attempts ?? 0), created_at: iso(e.created_at), delivered_at: isoOrNull(e.delivered_at), data: maskData(e.data) })),
    branches: br.rows.map((b: any) => ({
      id: b.id,
      parent_branch_id: b.parent_branch_id ?? null,
      fork_node_id: b.fork_node_id,
      exit: b.exit,
      node_id: b.node_id ?? null,
      status: b.status,
      created_at: iso(b.created_at),
      finished_at: isoOrNull(b.finished_at),
      steps: stepsOf.get(b.id) ?? [],
    })),
  }
}

// ---- WP3.4: bulk actions ----

export const MAX_BULK_RUNS = 500
const BULK_PARALLEL = 5

export type BulkRunAction = { kind: 'rerun'; version?: 'original' | 'latest' } | { kind: 'cancel' }

export interface BulkRunPreview {
  /** Runs the action would touch, at most MAX_BULK_RUNS. */
  count: number
  /** More runs match than the cap: run it again for the rest. */
  capped: boolean
}

export interface BulkRunResult extends BulkRunPreview {
  done: number
  failed: { runId: string; reason: string }[]
}

async function bulkTargets(f: RunSearchFilters, action: BulkRunAction): Promise<{ id: string; failedNode: string | null }[]> {
  const params: unknown[] = []
  const where = runWhere({ ...f, before: undefined, limit: undefined }, params)
  // A re-run takes a failed run that has not been re-run yet (never a completed one: it would send again); a cancel takes an open one.
  where.push(action.kind === 'cancel' ? `r.status IN ('running', 'waiting')` : `r.status = 'failed' AND r.subject_type = 'contact' AND NOT EXISTS (SELECT 1 FROM workflow_runs x WHERE x.parent_run_id = r.id)`)
  const r = await outreachPool().query(
    `SELECT r.id, (SELECT s.node_id FROM workflow_steps s WHERE s.run_id = r.id AND s.status IN ('error', 'failed') ORDER BY s.id DESC LIMIT 1) AS failed_node
       FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id
       LEFT JOIN outreach_contacts c ON r.subject_type = 'contact' AND c.id::text = r.subject_id
      WHERE ${where.join(' AND ')} ORDER BY r.started_at DESC, r.id LIMIT ${MAX_BULK_RUNS + 1}`,
    params
  )
  return r.rows.map((x: any) => ({ id: x.id, failedNode: x.failed_node ?? null }))
}

/** How many runs a bulk action on this filter would touch, for the inline confirm. */
export async function previewBulkRuns(f: RunSearchFilters, action: BulkRunAction): Promise<BulkRunPreview> {
  const t = await bulkTargets(f, action)
  return { count: Math.min(t.length, MAX_BULK_RUNS), capped: t.length > MAX_BULK_RUNS }
}

/**
 * Re-runs the matching failed runs from the node each failed at (from the start when none did), on their original or the
 * latest published version, or cancels the matching open ones. At most 500 runs, a few at a time through the single-run helpers.
 */
export async function bulkRunAction(f: RunSearchFilters, action: BulkRunAction, actor: WorkflowActor): Promise<BulkRunResult> {
  const found = await bulkTargets(f, action)
  const targets = found.slice(0, MAX_BULK_RUNS)
  const out: BulkRunResult = { count: targets.length, capped: found.length > MAX_BULK_RUNS, done: 0, failed: [] }
  for (let i = 0; i < targets.length; i += BULK_PARALLEL) {
    const batch = targets.slice(i, i + BULK_PARALLEL)
    const settled = await Promise.allSettled(
      batch.map(async t => {
        if (action.kind === 'cancel') return (await cancelRun(t.id, actor)) ? null : 'not_open'
        const res = await rerunRun(t.id, actor, { fromNodeId: t.failedNode ?? undefined, version: action.version ?? 'original' })
        return 'run' in res ? null : res.skipped
      })
    )
    settled.forEach((s, j) => {
      const reason = s.status === 'rejected' ? (s.reason as Error)?.message ?? 'error' : s.value
      if (reason) out.failed.push({ runId: batch[j].id, reason })
      else out.done++
    })
  }
  return out
}

// ---- WP3.4: top failures ----

export const FAILURE_PERIODS = { '24h': 1, '7d': 7, '30d': 30 } as const
export type FailurePeriod = keyof typeof FAILURE_PERIODS

export interface TopFailure {
  workflowId: string
  workflowName: string
  nodeId: string | null
  nodeType: string | null
  /** The error up to its first colon. */
  code: string
  count: number
  lastAt: string
}

/** Failed non-dry runs of the period grouped by workflow, the node they failed at and the error code; `since` is the period's start. */
export async function topFailures(period: FailurePeriod, o: { workflowId?: string; now?: Date } = {}): Promise<{ since: string; groups: TopFailure[] }> {
  const since = new Date((o.now ?? new Date()).getTime() - FAILURE_PERIODS[period] * 86_400_000)
  const params: unknown[] = [since]
  if (o.workflowId) params.push(o.workflowId)
  const r = await outreachPool().query(
    `SELECT r.workflow_id, w.name AS workflow_name, fs.node_id, fs.node_type,
            split_part(COALESCE(r.error, fs.error, 'unknown'), ':', 1) AS code, count(*)::int AS n, max(r.started_at) AS last_at
       FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id
       LEFT JOIN LATERAL (SELECT s.node_id, s.node_type, s.error FROM workflow_steps s WHERE s.run_id = r.id AND s.status IN ('error', 'failed') ORDER BY s.id DESC LIMIT 1) fs ON true
      WHERE w.scope = 'outreach' AND r.status = 'failed' AND NOT r.is_dry AND r.started_at >= $1${o.workflowId ? ' AND r.workflow_id = $2' : ''}
      GROUP BY r.workflow_id, w.name, fs.node_id, fs.node_type, code ORDER BY n DESC, last_at DESC LIMIT 20`,
    params
  )
  return {
    since: since.toISOString(),
    groups: r.rows.map((x: any) => ({ workflowId: x.workflow_id, workflowName: x.workflow_name, nodeId: x.node_id ?? null, nodeType: x.node_type ?? null, code: x.code, count: Number(x.n), lastAt: iso(x.last_at) })),
  }
}
