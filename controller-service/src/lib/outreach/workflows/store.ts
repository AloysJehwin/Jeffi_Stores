import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { getAgent } from '../agent/skill/store'
import { TOOL_NAMES } from '../agent/catalog'
import { istDayStart } from '../agent/guards'
import { outreachPool } from '../db'
import { normalizePhone } from '../phone'
import { recordEvent } from '../events'
import { cleanGroups } from './builders'
import { graphAgentIds, graphListedAgents, triggerNode } from './graph'
import { resolveAgent } from './nodes/agent-pick'
import { getWorkflowTemplate, EMPTY_GRAPH } from './templates'
import { upgradeGraph } from './migrate'
import type { TemplateSlots } from './message-checks'
import { templateSlots } from './template-slots'
import { validateGraph } from './validate'
import { listSecretNames } from './secrets'
import { settleSetupMarks } from './setup-marks'
import {
  EDGE_KINDS,
  NODE_ON_ERROR,
  type GraphValidation,
  type NodeOnError,
  type NodeSettings,
  type WorkflowActor,
  type WorkflowGraph,
  type WorkflowNode,
  type WorkflowRowFull,
  type WorkflowSettings,
  type WorkflowStatus,
  type WorkflowVersionRow,
} from './types'

// Workflows and their published versions (workflows / workflow_versions), flagship scope. Plain SQL.

export class WorkflowError extends Error {
  constructor(
    message: string,
    public status = 400,
    public validation?: GraphValidation
  ) {
    super(message)
    this.name = 'WorkflowError'
  }
}

/** A draft write lost to someone else's: carries who saved and when (the editor offers reload or keep mine). */
export class DraftConflict extends WorkflowError {
  constructor(public conflict: { rev: number; saved_by: string | null; saved_at: string }) {
    super('Someone else saved this draft while you were editing', 409)
    this.name = 'DraftConflict'
  }
}

const MAX_NODES = 200
const MAX_EDGES = 400
const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v))
const isoOrNull = (v: unknown): string | null => (v == null ? null : iso(v))
const COLS = `id, tenant_id, scope, slug, name, description, status, draft_graph, current_version_id, webhook_token_hash, settings, created_by, created_at, updated_at, archived_at, draft_rev, draft_saved_by, tags, folder`

/** The draft's revision and last writer ride along with the row (types.ts is shared, so they are typed here). */
export type DraftRev = { draft_rev: number; draft_saved_by: string | null }
export type VersionNote = { note: string | null }
/** WP4.3: the list's labels, kept off types.ts. */
export type WorkflowOrg = { tags: string[]; folder: string | null }

export function toWorkflow(r: any): WorkflowRowFull & DraftRev & WorkflowOrg {
  return {
    id: r.id,
    tenant_id: r.tenant_id ?? null,
    scope: r.scope ?? 'outreach',
    slug: r.slug,
    name: r.name,
    description: r.description ?? null,
    status: r.status,
    draft_graph: r.draft_graph ?? EMPTY_GRAPH,
    current_version_id: r.current_version_id ?? null,
    webhook_token_hash: r.webhook_token_hash ?? null,
    settings: r.settings && typeof r.settings === 'object' && !Array.isArray(r.settings) ? r.settings : {},
    created_by: r.created_by ?? null,
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
    archived_at: isoOrNull(r.archived_at),
    draft_rev: Number(r.draft_rev ?? 0),
    draft_saved_by: r.draft_saved_by ?? null,
    tags: Array.isArray(r.tags) ? r.tags.map(String) : [],
    folder: typeof r.folder === 'string' && r.folder ? r.folder : null,
  }
}

export function toVersion(r: any): WorkflowVersionRow & VersionNote {
  return { note: r.note ?? null, id: r.id, workflow_id: r.workflow_id, version: Number(r.version), graph: r.graph, validation: r.validation ?? { ok: true, errors: [], warnings: [] }, created_by: r.created_by ?? null, created_at: iso(r.created_at) }
}

const validate = (graph: WorkflowGraph) => validateGraph(graph, { toolNames: TOOL_NAMES })

/** Before a graph may run (publish, activate): template steps must also fill the chosen template. */
const validateToRun = (graph: WorkflowGraph, templates: TemplateSlots | undefined) => validateGraph(graph, { toolNames: TOOL_NAMES, templates })

/** A graph from the editor: nodes and edges, bounded, with the fields the engine reads; notes and builders for the canvas. */
export function cleanGraph(raw: unknown): WorkflowGraph {
  const g = (raw && typeof raw === 'object' ? raw : {}) as Partial<WorkflowGraph>
  const nodes = Array.isArray(g.nodes) ? g.nodes : []
  const edges = Array.isArray(g.edges) ? g.edges : []
  if (nodes.length > MAX_NODES) throw new WorkflowError(`A workflow can have at most ${MAX_NODES} steps`, 422)
  if (edges.length > MAX_EDGES) throw new WorkflowError(`A workflow can have at most ${MAX_EDGES} connections`, 422)
  const items = g.engine === 'items'
  return {
    ...(items ? { engine: 'items' as const } : {}),
    ...(items ? cleanPinData(g.pinData, nodes) : {}),
    nodes: nodes.map(n => ({
      id: String(n?.id ?? ''),
      type: String(n?.type ?? ''),
      ...(typeof n?.label === 'string' && n.label.trim() ? { label: n.label.trim().slice(0, 80) } : {}),
      config: n?.config && typeof n.config === 'object' && !Array.isArray(n.config) ? n.config : {},
      position: { x: Number(n?.position?.x) || 0, y: Number(n?.position?.y) || 0 },
      ...nodeExtras(n),
    })),
    edges: edges.map(e => ({
      id: String(e?.id ?? ''),
      from: String(e?.from ?? ''),
      fromPort: String(e?.fromPort ?? ''),
      to: String(e?.to ?? ''),
      ...(items && typeof e?.toPort === 'string' && e.toPort && e.toPort !== 'main' ? { toPort: e.toPort.slice(0, 64) } : {}),
      ...(e?.kind && e.kind !== 'main' && (EDGE_KINDS as readonly string[]).includes(e.kind) ? { kind: e.kind } : {}),
    })),
    ...cleanNotes(g.notes),
    ...cleanGroups(g.groups, nodes.map(n => ({ id: String(n?.id ?? ''), type: String(n?.type ?? '') }))),
  }
}

const MAX_PIN_DATA_BYTES = 1_000_000

/** n8n pinData: items per node still in the graph, at most 1 MB in all. */
function cleanPinData(raw: unknown, nodes: unknown[]): Pick<WorkflowGraph, 'pinData'> {
  if (!isObj(raw)) return {}
  const ids = new Set(nodes.map(n => String((n as { id?: unknown })?.id ?? '')))
  const out: NonNullable<WorkflowGraph['pinData']> = {}
  for (const [id, list] of Object.entries(raw)) {
    if (!ids.has(id) || !Array.isArray(list)) continue
    out[id] = list.filter(isObj).map(it => ({ json: isObj(it.json) ? it.json : {}, ...(isObj(it.binary) ? { binary: it.binary } : {}) }))
  }
  if (!Object.keys(out).length) return {}
  if (JSON.stringify(out).length > MAX_PIN_DATA_BYTES) throw new WorkflowError('Pinned data can be at most 1 MB in all', 422)
  return { pinData: out }
}

const MAX_NOTES = 100
const MAX_NOTE_TEXT = 4000

/** Sticky notes (WP3.3): bounded, only the fields the canvas draws; omitted when there are none. */
function cleanNotes(raw: unknown): Pick<WorkflowGraph, 'notes'> {
  if (!Array.isArray(raw) || !raw.length) return {}
  const notes = raw.slice(0, MAX_NOTES).filter(isObj).map(n => {
    const w = Number((n.size as { width?: number } | undefined)?.width)
    const h = Number((n.size as { height?: number } | undefined)?.height)
    const px = Number((n.position as { x?: number } | undefined)?.x)
    const py = Number((n.position as { y?: number } | undefined)?.y)
    return {
      id: String(n.id ?? '').slice(0, 60),
      text: typeof n.text === 'string' ? n.text.slice(0, MAX_NOTE_TEXT) : '',
      ...(typeof n.color === 'string' && n.color ? { color: n.color.slice(0, 20) } : {}),
      position: { x: Number.isFinite(px) ? px : 0, y: Number.isFinite(py) ? py : 0 },
      ...(w > 0 && h > 0 ? { size: { width: Math.min(w, 2000), height: Math.min(h, 2000) } } : {}),
    }
  }).filter(n => n.id)
  return notes.length ? { notes } : {}
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const MAX_PIN_BYTES = 32_000

/** Retry, timeout, deactivated and pinned output, in the shape the engine reads; validate.ts checks the ranges. */
function nodeExtras(n: unknown): Pick<WorkflowNode, 'settings' | 'disabled' | 'pinned'> {
  if (!isObj(n)) return {}
  const out: Pick<WorkflowNode, 'settings' | 'disabled' | 'pinned'> = {}
  const st = n.settings
  if (isObj(st)) {
    const settings: NodeSettings = {}
    if (isObj(st.retry)) {
      const r = st.retry
      settings.retry = { maxAttempts: Math.trunc(Number(r.maxAttempts) || 0), delaySeconds: Math.trunc(Number(r.delaySeconds) || 0), backoff: r.backoff === 'exponential' ? 'exponential' : 'fixed' }
    }
    if (st.timeoutSeconds != null && st.timeoutSeconds !== '') settings.timeoutSeconds = Math.trunc(Number(st.timeoutSeconds) || 0)
    if (st.maxBlockedMinutes != null && st.maxBlockedMinutes !== '') settings.maxBlockedMinutes = Math.trunc(Number(st.maxBlockedMinutes) || 0)
    if (typeof st.onError === 'string' && (NODE_ON_ERROR as readonly string[]).includes(st.onError)) settings.onError = st.onError as NodeOnError
    if (st.alwaysOutputData === true) settings.alwaysOutputData = true
    if (st.executeOnce === true) settings.executeOnce = true
    if (typeof st.notes === 'string' && st.notes.trim()) settings.notes = st.notes.slice(0, 2000)
    if (Object.keys(settings).length) out.settings = settings
  }
  if (n.disabled === true) out.disabled = true
  const pin = n.pinned
  if (isObj(pin) && typeof pin.port === 'string' && isObj(pin.output)) {
    if (JSON.stringify(pin.output).length > MAX_PIN_BYTES) throw new WorkflowError('A pinned output can be at most 32 KB', 422)
    out.pinned = {
      port: pin.port.slice(0, 40),
      output: pin.output,
      ...(typeof pin.runId === 'string' ? { runId: pin.runId.slice(0, 40) } : {}),
      ...(typeof pin.pinnedAt === 'string' ? { pinnedAt: pin.pinnedAt.slice(0, 40) } : {}),
    }
  }
  return out
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

function intIn(v: unknown, min: number, max: number, what: string): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isInteger(n) || n < min || n > max) throw new WorkflowError(`${what} must be a whole number from ${min} to ${max}`)
  return n
}

/** Workflow settings from the editor, checked. A key left out is dropped (the platform default applies). */
export function cleanSettings(raw: unknown, workflowId?: string): WorkflowSettings {
  if (!isObj(raw)) return {}
  const out: WorkflowSettings = {}
  const num = (key: 'retentionDays' | 'maxConcurrentRuns' | 'maxRunsPerHour' | 'runTimeoutMinutes', min: number, max: number, what: string) => {
    if (!(key in raw)) return
    const v = intIn(raw[key], min, max, what)
    if (v !== null) out[key] = v
  }
  num('retentionDays', 1, 3650, 'Keep runs for (days)')
  num('maxConcurrentRuns', 1, 10_000, 'Runs at once')
  num('maxRunsPerHour', 1, 100_000, 'Runs per hour')
  num('runTimeoutMinutes', 1, 43_200, 'Run time limit (minutes)')
  if (raw.alertOnFailure === true) out.alertOnFailure = true
  if (typeof raw.errorWorkflowId === 'string' && raw.errorWorkflowId) {
    if (!UUID_RE.test(raw.errorWorkflowId)) throw new WorkflowError('Pick an error workflow from the list')
    if (raw.errorWorkflowId === workflowId) throw new WorkflowError('A workflow cannot be its own error workflow')
    out.errorWorkflowId = raw.errorWorkflowId
  }
  if (isObj(raw.variables)) {
    const entries = Object.entries(raw.variables)
    if (entries.length > 50) throw new WorkflowError('A workflow can have at most 50 variables')
    const vars: Record<string, string> = {}
    for (const [k, v] of entries) {
      if (!VAR_NAME.test(k)) throw new WorkflowError(`Variable names use letters, digits and _ (${k.slice(0, 40)})`)
      vars[k] = String(v ?? '').slice(0, 2000)
    }
    if (Object.keys(vars).length) out.variables = vars
  }
  if (Array.isArray(raw.testNumbers)) {
    const nums = new Set<string>()
    for (const entry of raw.testNumbers) {
      const n = normalizePhone(entry)
      if (!n) throw new WorkflowError(`Test numbers need the country code, like +919876543210 (${String(entry).slice(0, 20)})`)
      nums.add(n)
    }
    if (nums.size > 20) throw new WorkflowError('A workflow can have at most 20 test numbers')
    if (nums.size) out.testNumbers = [...nums]
  }
  return out
}

const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'workflow'

// ---- reading ----

export interface WorkflowSummary {
  id: string
  slug: string
  name: string
  description: string | null
  status: WorkflowStatus
  published: boolean
  /** The draft's trigger node type, null for an empty draft. */
  trigger: string | null
  updated_at: string
  tags: string[]
  folder: string | null
  /** Set only in the archive view. */
  archived_at: string | null
  /** Runs by status, all time. */
  runs: Record<'running' | 'waiting' | 'completed' | 'failed' | 'cancelled', number>
  /** Finished since IST midnight. */
  today: { completed: number; failed: number }
}

export interface ListFilters {
  /** A workflow must carry every tag listed. */
  tags?: string[]
  /** A folder name; '' means workflows with no folder. */
  folder?: string
  /** Matches the name, slug, description or a tag. */
  q?: string
  /** The archive view. */
  archived?: boolean
}

const likeOf = (q: string) => `%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`

export async function listWorkflows(filters: ListFilters = {}, now: Date = new Date()): Promise<WorkflowSummary[]> {
  const pool = outreachPool()
  const where = [`w.scope = 'outreach'`, filters.archived ? 'w.archived_at IS NOT NULL' : 'w.archived_at IS NULL']
  const params: unknown[] = []
  const add = (v: unknown) => (params.push(v), `$${params.length}`)
  const tags = cleanTags(filters.tags)
  if (tags.length) where.push(`w.tags @> ${add(tags)}::text[]`)
  if (filters.folder !== undefined) where.push(filters.folder === '' ? 'w.folder IS NULL' : `w.folder = ${add(cleanFolder(filters.folder))}`)
  const q = String(filters.q ?? '').trim().slice(0, 80)
  if (q) {
    const like = add(likeOf(q))
    where.push(`(w.name ILIKE ${like} OR w.slug ILIKE ${like} OR w.description ILIKE ${like} OR EXISTS (SELECT 1 FROM unnest(w.tags) t WHERE t ILIKE ${like}))`)
  }
  const cond = where.join(' AND ')
  const base = [...params]
  const dayAt = add(istDayStart(now))
  const [ws, counts, today] = await Promise.all([
    pool.query(`SELECT ${COLS.split(', ').map(c => `w.${c}`).join(', ')} FROM workflows w WHERE ${cond} ORDER BY w.updated_at DESC`, base),
    pool.query(`SELECT r.workflow_id, r.status, count(*)::int AS n FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id WHERE ${cond} GROUP BY r.workflow_id, r.status`, base),
    pool.query(
      `SELECT r.workflow_id, r.status, count(*)::int AS n FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id
        WHERE ${cond} AND r.status IN ('completed', 'failed') AND r.finished_at >= ${dayAt} GROUP BY r.workflow_id, r.status`,
      params
    ),
  ])
  const by = new Map<string, WorkflowSummary['runs']>()
  const day = new Map<string, WorkflowSummary['today']>()
  for (const c of counts.rows as { workflow_id: string; status: keyof WorkflowSummary['runs']; n: number }[]) {
    const cur = by.get(c.workflow_id) ?? { running: 0, waiting: 0, completed: 0, failed: 0, cancelled: 0 }
    cur[c.status] = Number(c.n)
    by.set(c.workflow_id, cur)
  }
  for (const c of today.rows as { workflow_id: string; status: 'completed' | 'failed'; n: number }[]) {
    const cur = day.get(c.workflow_id) ?? { completed: 0, failed: 0 }
    cur[c.status] = Number(c.n)
    day.set(c.workflow_id, cur)
  }
  return ws.rows.map((r: any) => {
    const w = toWorkflow(r)
    return {
      id: w.id,
      slug: w.slug,
      name: w.name,
      description: w.description,
      status: w.status,
      published: !!w.current_version_id,
      trigger: triggerNode(w.draft_graph)?.type ?? null,
      updated_at: w.updated_at,
      tags: w.tags,
      folder: w.folder,
      archived_at: w.archived_at,
      runs: by.get(w.id) ?? { running: 0, waiting: 0, completed: 0, failed: 0, cancelled: 0 },
      today: day.get(w.id) ?? { completed: 0, failed: 0 },
    }
  })
}

export interface WorkflowDetail {
  workflow: Omit<WorkflowRowFull, 'webhook_token_hash'> & DraftRev & { has_webhook: boolean }
  /** Newest first (the last 50), with their graphs. */
  versions: (WorkflowVersionRow & VersionNote)[]
  /** The draft, checked now. */
  validation: GraphValidation
}

const publicRow = (w: WorkflowRowFull & DraftRev): WorkflowDetail['workflow'] => {
  const { webhook_token_hash, ...rest } = w
  return { ...rest, has_webhook: !!webhook_token_hash }
}

export async function getWorkflowRow(id: string): Promise<(WorkflowRowFull & DraftRev) | null> {
  const r = await outreachPool().query(`SELECT ${COLS} FROM workflows WHERE id = $1 AND scope = 'outreach' AND archived_at IS NULL`, [id])
  return r.rows[0] ? toWorkflow(r.rows[0]) : null
}

export async function getVersion(versionId: string): Promise<WorkflowVersionRow | null> {
  const r = await outreachPool().query(`SELECT * FROM workflow_versions WHERE id = $1`, [versionId])
  return r.rows[0] ? toVersion(r.rows[0]) : null
}

export async function getWorkflow(id: string): Promise<WorkflowDetail | null> {
  const row = await getWorkflowRow(id)
  if (!row) return null
  // The editor sees the draft with retired node types upgraded (migrate/); its next save stores that.
  const w = { ...row, draft_graph: upgradeGraph(row.draft_graph).graph }
  // With graphs: the editor compares the current version with the draft, and a run is drawn on the version it ran.
  const v = await outreachPool().query(`SELECT id, workflow_id, version, graph, validation, created_by, created_at, note FROM workflow_versions WHERE workflow_id = $1 AND version > 0 ORDER BY version DESC LIMIT 50`, [id])
  return {
    workflow: publicRow(w),
    versions: v.rows.map(toVersion),
    validation: validate(w.draft_graph),
  }
}

// ---- writing ----

/** The stock showcase-offer agent of the flagship, if its row exists. */
async function showcaseAgentId(): Promise<string> {
  const r = await outreachPool().query(`SELECT id FROM outreach_skills WHERE slug = 'showcase-offer' AND tenant_id IS NULL AND archived_at IS NULL ORDER BY created_at LIMIT 1`)
  return r.rows[0]?.id ?? ''
}

/** The flagship's stock agents by slug, so a template can pick the ones this store has. */
async function stockAgents(): Promise<Record<string, string>> {
  const r = await outreachPool().query(`SELECT slug, id FROM outreach_skills WHERE tenant_id IS NULL AND archived_at IS NULL ORDER BY created_at DESC`)
  const out: Record<string, string> = {}
  for (const row of r.rows ?? []) out[row.slug] = row.id
  return out
}

/** A template's graph as a new workflow made from it now gets it. Null for an unknown template. */
export async function buildTemplateGraph(key: string): Promise<WorkflowGraph | null> {
  const template = getWorkflowTemplate(key)
  return template ? template.build({ showcaseAgentId: await showcaseAgentId(), agents: await stockAgents().catch(() => ({})) }) : null
}

export interface CreateWorkflowInput {
  name: string
  description?: string
  templateKey?: string
}

export async function createWorkflow(input: CreateWorkflowInput, actor: WorkflowActor): Promise<WorkflowRowFull> {
  const name = String(input.name ?? '').trim().slice(0, 100)
  if (!name) throw new WorkflowError('A workflow needs a name')
  const template = input.templateKey ? getWorkflowTemplate(input.templateKey) : null
  if (input.templateKey && !template) throw new WorkflowError('Unknown template', 404)
  // A blank workflow is an n8n-style items workflow; templates keep the engine they were written for.
  const graph: WorkflowGraph = template ? template.build({ showcaseAgentId: await showcaseAgentId(), agents: await stockAgents().catch(() => ({})) }) : { ...EMPTY_GRAPH, engine: 'items' }
  const pool = outreachPool()
  const base = slugify(name)
  for (let i = 0; i < 20; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`
    const r = await pool.query(
      `INSERT INTO workflows (scope, slug, name, description, draft_graph, created_by)
       VALUES ('outreach', $1, $2, $3, $4, $5)
       ON CONFLICT (scope, slug) WHERE archived_at IS NULL DO NOTHING RETURNING ${COLS}`,
      [slug, name, input.description?.trim().slice(0, 500) || template?.description || null, JSON.stringify(graph), actor.id ?? actor.label]
    )
    if (r.rows[0]) {
      const w = toWorkflow(r.rows[0])
      await recordEvent(null, 'workflow_created', { actor: actor.label, data: { workflowId: w.id, slug, template: template?.key ?? null } })
      return w
    }
  }
  throw new WorkflowError('Could not find a free name for this workflow', 409)
}

/** A new draft with a free slug: used by import and duplicate. */
export async function insertDraft(
  input: { name: string; description: string | null; graph: WorkflowGraph; settings: WorkflowSettings },
  actor: WorkflowActor,
  event: Record<string, unknown>
): Promise<WorkflowRowFull & DraftRev> {
  const name = String(input.name ?? '').trim().slice(0, 100)
  if (!name) throw new WorkflowError('A workflow needs a name')
  const pool = outreachPool()
  const base = slugify(name)
  for (let i = 0; i < 20; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`
    const r = await pool.query(
      `INSERT INTO workflows (scope, slug, name, description, draft_graph, settings, created_by, draft_saved_by)
       VALUES ('outreach', $1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (scope, slug) WHERE archived_at IS NULL DO NOTHING RETURNING ${COLS}`,
      [slug, name, input.description, JSON.stringify(input.graph), JSON.stringify(input.settings), actor.id ?? actor.label, actor.label]
    )
    if (r.rows[0]) {
      const w = toWorkflow(r.rows[0])
      await recordEvent(null, 'workflow_created', { actor: actor.label, data: { workflowId: w.id, slug, ...event } })
      return w
    }
  }
  throw new WorkflowError('Could not find a free name for this workflow', 409)
}

export interface DraftPatch {
  name?: string
  description?: string | null
  graph?: unknown
  /** Merged into the current settings; null clears a key. */
  settings?: Record<string, unknown>
}

export interface DraftWriteOpts {
  /** The revision the caller edited; a different current revision is a conflict. */
  rev?: number
  /** Write over whatever is there ("keep mine"). */
  force?: boolean
}

export async function updateDraft(id: string, patch: DraftPatch, actor: WorkflowActor, opts: DraftWriteOpts = {}): Promise<{ workflow: WorkflowRowFull & DraftRev; validation: GraphValidation }> {
  const cur = await getWorkflowRow(id)
  if (!cur) throw new WorkflowError('Workflow not found', 404)
  const sets: string[] = []
  const params: unknown[] = [id]
  const set = (col: string, v: unknown) => {
    params.push(v)
    sets.push(`${col} = $${params.length}`)
  }
  if (patch.name !== undefined) {
    const name = String(patch.name).trim().slice(0, 100)
    if (!name) throw new WorkflowError('A workflow needs a name')
    set('name', name)
  }
  if (patch.description !== undefined) set('description', patch.description ? String(patch.description).trim().slice(0, 500) : null)
  let graph = cur.draft_graph
  if (patch.graph !== undefined) {
    // A step set up since the template left it out loses its "(needs setup)".
    graph = settleSetupMarks(cleanGraph(patch.graph), () => new Set(listSecretNames()))
    set('draft_graph', JSON.stringify(graph))
  }
  if (patch.settings !== undefined) {
    const merged = cleanSettings({ ...(cur.settings ?? {}), ...(isObj(patch.settings) ? patch.settings : {}) }, cur.id)
    if (merged.errorWorkflowId && merged.errorWorkflowId !== cur.settings?.errorWorkflowId) {
      const target = await getWorkflowRow(merged.errorWorkflowId)
      if (!target) throw new WorkflowError('That error workflow does not exist')
      // WP2.4: it must start with the error trigger.
      if (target.draft_graph?.nodes?.some(n => n.type.startsWith('trigger.') && n.type !== 'trigger.error')) throw new WorkflowError('The error workflow must start with "On workflow error"')
    }
    set('settings', JSON.stringify(merged))
  }
  if (!sets.length) return { workflow: cur, validation: validate(graph) }
  // The revision check and the bump are one statement, so two writers cannot both pass it.
  let guard = ''
  if (opts.rev !== undefined && !opts.force) {
    params.push(opts.rev)
    guard = ` AND draft_rev = $${params.length}`
  }
  params.push(actor.label)
  const r = await outreachPool().query(
    `UPDATE workflows SET ${sets.join(', ')}, draft_rev = draft_rev + 1, draft_saved_by = $${params.length}, updated_at = now() WHERE id = $1 AND archived_at IS NULL${guard} RETURNING ${COLS}`,
    params
  )
  if (!r.rows[0]) {
    const now = guard ? await getWorkflowRow(id) : null
    if (!now) throw new WorkflowError('Workflow not found', 404)
    throw new DraftConflict({ rev: now.draft_rev, saved_by: now.draft_saved_by, saved_at: now.updated_at })
  }
  return { workflow: toWorkflow(r.rows[0]), validation: validate(graph) }
}

/** Puts a published version's graph back in the draft (publish to make it live again). */
export async function restoreVersion(id: string, versionId: string, actor: WorkflowActor): Promise<{ workflow: WorkflowRowFull & DraftRev; validation: GraphValidation }> {
  const cur = await getWorkflowRow(id)
  if (!cur) throw new WorkflowError('Workflow not found', 404)
  const v = await getVersion(versionId)
  if (!v || v.workflow_id !== id) throw new WorkflowError('Version not found', 404)
  const out = await updateDraft(id, { graph: v.graph }, actor)
  await recordEvent(null, 'workflow_version_restored', { actor: actor.label, data: { workflowId: id, version: v.version } }).catch(() => {})
  return out
}

/** The agents a graph uses that are gone, archived or not active: an active workflow may only run live agents. */
async function inactiveAgents(graph: WorkflowGraph): Promise<string[]> {
  const bad: string[] = []
  const listed = new Set(graphListedAgents(graph))
  for (const ref of graphAgentIds(graph)) {
    // A router's or team's list holds slugs (the flagship's agents) or ids; a skill field holds an id.
    if (listed.has(ref)) {
      const p = await resolveAgent(ref)
      if (!p) bad.push(`${ref} (gone or archived)`)
      else if (p.status !== 'active') bad.push(`${p.title} (${p.status})`)
      continue
    }
    const a = await getAgent(ref)
    if (!a) bad.push('an agent that no longer exists')
    else if (a.archived) bad.push(`${a.resolved.skill.meta.title} (archived)`)
    else if (a.status !== 'active') bad.push(`${a.resolved.skill.meta.title} (${a.status})`)
  }
  return bad
}

const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, (x as Record<string, unknown>)[k]])) : x))

/**
 * Freezes the draft as the next version, in one transaction with the workflow row locked: two publishes at once get n
 * and n+1 (or the second sees the first and returns it, `unchanged`). A draft equal to the current version makes no copy.
 */
export async function publishWorkflow(id: string, actor: WorkflowActor, opts: { note?: string } = {}): Promise<{ workflow: WorkflowRowFull & DraftRev; version: WorkflowVersionRow & VersionNote; unchanged?: boolean }> {
  const note = opts.note?.trim().slice(0, 200) || null
  // Read before the row lock, so the transaction does not wait on it.
  const templates = await templateSlots()
  const client = await outreachPool().connect()
  let out: { workflow: WorkflowRowFull & DraftRev; version: WorkflowVersionRow & VersionNote; unchanged?: boolean }
  try {
    await client.query('BEGIN')
    const locked = await client.query(`SELECT ${COLS} FROM workflows WHERE id = $1 AND scope = 'outreach' AND archived_at IS NULL FOR UPDATE`, [id])
    if (!locked.rows[0]) throw new WorkflowError('Workflow not found', 404)
    const row = toWorkflow(locked.rows[0])
    // A version is published with retired node types upgraded; runs already on older versions keep theirs.
    const cur = { ...row, draft_graph: upgradeGraph(row.draft_graph).graph }
    if (cur.current_version_id) {
      const v = await client.query(`SELECT * FROM workflow_versions WHERE id = $1`, [cur.current_version_id])
      if (v.rows[0] && stable(v.rows[0].graph) === stable(cur.draft_graph)) {
        await client.query('COMMIT')
        return { workflow: cur, version: toVersion(v.rows[0]), unchanged: true }
      }
    }
    const validation = validateToRun(cur.draft_graph, templates)
    if (!validation.ok) throw new WorkflowError('Fix the problems in the workflow before publishing', 422, validation)
    // An active workflow runs the new version at once, so it gets the same agent check as activating.
    if (cur.status === 'active') {
      const bad = await inactiveAgents(cur.draft_graph)
      if (bad.length) throw new WorkflowError(`Activate the agents this workflow uses first: ${[...new Set(bad)].join(', ')}`, 409)
    }
    const v = await client.query(
      `INSERT INTO workflow_versions (workflow_id, version, graph, validation, created_by, note)
       VALUES ($1, COALESCE((SELECT max(version) FILTER (WHERE version > 0) FROM workflow_versions WHERE workflow_id = $1), 0) + 1, $2, $3, $4, $5) RETURNING *`,
      [id, JSON.stringify(cur.draft_graph), JSON.stringify(validation), actor.id ?? actor.label, note]
    )
    const version = toVersion(v.rows[0])
    const w = await client.query(`UPDATE workflows SET current_version_id = $2, updated_at = now() WHERE id = $1 RETURNING ${COLS}`, [id, version.id])
    await client.query('COMMIT')
    out = { workflow: toWorkflow(w.rows[0]), version }
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
  await recordEvent(null, 'workflow_published', { actor: actor.label, data: { workflowId: id, version: out.version.version, note } })
  await syncSchedulesSafe(id)
  return out
}

export async function setWorkflowStatus(id: string, status: WorkflowStatus, actor: WorkflowActor): Promise<WorkflowRowFull> {
  if (status !== 'active' && status !== 'paused' && status !== 'draft') throw new WorkflowError('Unknown status')
  const cur = await getWorkflowRow(id)
  if (!cur) throw new WorkflowError('Workflow not found', 404)
  if (status === 'active') {
    if (!cur.current_version_id) throw new WorkflowError('Publish the workflow before activating it', 409)
    const version = await getVersion(cur.current_version_id)
    if (!version) throw new WorkflowError('The published version is missing', 409)
    const validation = validateToRun(version.graph, await templateSlots())
    if (!validation.ok) throw new WorkflowError('The published version has problems; fix and publish again', 422, validation)
    const bad = await inactiveAgents(version.graph)
    if (bad.length) throw new WorkflowError(`Activate the agents this workflow uses first: ${[...new Set(bad)].join(', ')}`, 409)
    const clash = await webhookClash(id, version.graph)
    if (clash) throw new WorkflowError(clash, 409)
  }
  const r = await outreachPool().query(`UPDATE workflows SET status = $2, updated_at = now() WHERE id = $1 AND archived_at IS NULL RETURNING ${COLS}`, [id, status])
  await recordEvent(null, 'workflow_status', { actor: actor.label, data: { workflowId: id, from: cur.status, to: status } })
  await syncSchedulesSafe(id)
  return toWorkflow(r.rows[0])
}

/** Archives the workflow and cancels its open runs. */
export async function archiveWorkflow(id: string, actor: WorkflowActor): Promise<void> {
  const pool = outreachPool()
  const r = await pool.query(`UPDATE workflows SET archived_at = now(), status = 'paused', updated_at = now() WHERE id = $1 AND archived_at IS NULL RETURNING id`, [id])
  if (!r.rows[0]) throw new WorkflowError('Workflow not found', 404)
  await pool.query(
    `UPDATE workflow_runs SET status = 'cancelled', outcome = 'workflow_archived', wait = NULL, wake_at = NULL, lease_until = NULL, finished_at = now(), updated_at = now() WHERE workflow_id = $1 AND status IN ('running', 'waiting')`,
    [id]
  )
  await recordEvent(null, 'workflow_archived', { actor: actor.label, data: { workflowId: id } })
  await syncSchedulesSafe(id)
}

/** Brings an archived workflow back, paused (its runs stay cancelled). Its slug may be taken by now: a free one is found. */
export async function restoreWorkflow(id: string, actor: WorkflowActor): Promise<WorkflowRowFull & DraftRev & WorkflowOrg> {
  const pool = outreachPool()
  const cur = await pool.query(`SELECT slug FROM workflows WHERE id = $1 AND scope = 'outreach' AND archived_at IS NOT NULL`, [id])
  if (!cur.rows[0]) throw new WorkflowError('Archived workflow not found', 404)
  const base = String(cur.rows[0].slug)
  for (let i = 0; i < 20; i++) {
    const slug = i === 0 ? base : `${base.slice(0, 44)}-${i + 1}`
    try {
      const r = await pool.query(`UPDATE workflows SET archived_at = NULL, status = 'paused', slug = $2, updated_at = now() WHERE id = $1 AND archived_at IS NOT NULL RETURNING ${COLS}`, [id, slug])
      if (!r.rows[0]) throw new WorkflowError('Archived workflow not found', 404)
      await recordEvent(null, 'workflow_restored', { actor: actor.label, data: { workflowId: id, slug } })
      return toWorkflow(r.rows[0])
    } catch (e) {
      if ((e as { code?: string }).code !== '23505') throw e
    }
  }
  throw new WorkflowError('Could not find a free name for this workflow', 409)
}

const MAX_TAGS = 20
const TAG_RE = /[^a-z0-9 _.-]+/g

/** Tags as stored: lowercase, letters digits space _ . - only, at most 32 characters, no repeats, at most 20. */
export function cleanTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const t of raw) {
    const tag = String(t ?? '').toLowerCase().replace(TAG_RE, '').replace(/\s+/g, ' ').trim().slice(0, 32).trim()
    if (tag && !out.includes(tag)) out.push(tag)
    if (out.length >= MAX_TAGS) break
  }
  return out
}

/** A folder name: trimmed, at most 60 characters; empty means none. */
export function cleanFolder(raw: unknown): string | null {
  const f = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
  return f || null
}

/** Sets the labels from the list. Not a draft write: the draft revision and the graph stay as they are. */
export async function setWorkflowMeta(id: string, patch: { tags?: unknown; folder?: unknown }, actor: WorkflowActor): Promise<WorkflowRowFull & DraftRev & WorkflowOrg> {
  const sets: string[] = []
  const params: unknown[] = [id]
  const set = (col: string, v: unknown) => {
    params.push(v)
    sets.push(`${col} = $${params.length}`)
  }
  if (patch.tags !== undefined) set('tags', cleanTags(patch.tags))
  if (patch.folder !== undefined) set('folder', cleanFolder(patch.folder))
  if (!sets.length) throw new WorkflowError('Nothing to update')
  const r = await outreachPool().query(`UPDATE workflows SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND scope = 'outreach' AND archived_at IS NULL RETURNING ${COLS}`, params)
  if (!r.rows[0]) throw new WorkflowError('Workflow not found', 404)
  await recordEvent(null, 'workflow_organised', { actor: actor.label, data: { workflowId: id } }).catch(() => {})
  return toWorkflow(r.rows[0])
}

/** The tags and folders in use, for the filter bar. */
export async function listFacets(opts: { archived?: boolean } = {}): Promise<{ tags: string[]; folders: string[] }> {
  const arch = opts.archived ? 'archived_at IS NOT NULL' : 'archived_at IS NULL'
  const pool = outreachPool()
  const [t, f] = await Promise.all([
    pool.query(`SELECT DISTINCT unnest(tags) AS tag FROM workflows WHERE scope = 'outreach' AND ${arch} ORDER BY tag`),
    pool.query(`SELECT DISTINCT folder FROM workflows WHERE scope = 'outreach' AND ${arch} AND folder IS NOT NULL ORDER BY folder`),
  ])
  return { tags: (t.rows ?? []).map((r: any) => String(r.tag)), folders: (f.rows ?? []).map((r: any) => String(r.folder)) }
}

/** n8n refuses to activate a workflow whose Webhook or Form path another active workflow already listens on. */
async function webhookClash(id: string, graph: WorkflowGraph): Promise<string | null> {
  if (graph.engine !== 'items') return null
  const { cleanPath } = await import('./items/webhook-trigger')
  const { formPath } = await import('./items/form-trigger')
  const keys = (g: WorkflowGraph) =>
    g.nodes.filter(n => !n.disabled).flatMap(n =>
      n.type === 'core.webhook' ? [`${String(n.config?.httpMethod ?? 'GET').toUpperCase()} ${cleanPath(n.config?.path) || n.id}`] : n.type === 'core.formTrigger' ? [`FORM ${formPath(n)}`] : []
    )
  const mine = new Set(keys(graph))
  if (!mine.size) return null
  const r = await outreachPool().query(
    `SELECT w.name, v.graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id
      WHERE w.id <> $1 AND w.status = 'active' AND w.scope = 'outreach' AND w.archived_at IS NULL AND v.graph->>'engine' = 'items'`,
    [id]
  )
  for (const row of r.rows ?? []) {
    const hit = keys(row.graph as WorkflowGraph).find(k => mine.has(k))
    if (hit) return `"${row.name}" already listens on ${hit.replace(/^FORM /, 'form ')}; change the path or deactivate it first`
  }
  return null
}

/** Keeps workflow_schedules in step with the workflow (schedules.ts); a failure never fails the publish or status change. */
async function syncSchedulesSafe(id: string): Promise<void> {
  try {
    await (await import('./schedules')).syncSchedules(id)
  } catch (e) {
    console.error('[workflow] schedule sync failed:', (e as Error)?.message)
  }
}

// ---- webhook token ----

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex')

/** A new secret for trigger.webhook: returned once, only its sha256 is kept. */
export async function rotateWebhookToken(id: string, actor: WorkflowActor): Promise<{ token: string }> {
  const token = `wfk_${randomBytes(24).toString('base64url')}`
  const r = await outreachPool().query(`UPDATE workflows SET webhook_token_hash = $2, updated_at = now() WHERE id = $1 AND archived_at IS NULL RETURNING id`, [id, hashToken(token)])
  if (!r.rows[0]) throw new WorkflowError('Workflow not found', 404)
  await recordEvent(null, 'workflow_webhook_rotated', { actor: actor.label, data: { workflowId: id } })
  return { token }
}

/** Constant-time check of a presented token against the stored hash. */
export async function verifyWebhookToken(id: string, token: string): Promise<boolean> {
  if (!token || typeof token !== 'string') return false
  const r = await outreachPool().query(`SELECT webhook_token_hash FROM workflows WHERE id = $1 AND archived_at IS NULL`, [id])
  const stored: string | undefined = r.rows[0]?.webhook_token_hash
  if (!stored) return false
  const a = Buffer.from(hashToken(token), 'hex')
  const b = Buffer.from(stored, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}
