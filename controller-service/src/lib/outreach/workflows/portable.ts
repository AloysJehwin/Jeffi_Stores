import { TOOL_NAMES } from '../agent/catalog'
import { outreachPool } from '../db'
import { nodeSpec, refKind, visibleFields } from './node-manifest'
import { cleanGraph, cleanSettings, getWorkflowRow, insertDraft, WorkflowError, type DraftRev } from './store'
import { validateGraph } from './validate'
import type { GraphValidation, NodeGroup, WorkflowActor, WorkflowEdge, WorkflowGraph, WorkflowNode, WorkflowRowFull, WorkflowSettings } from './types'

// Export, import and duplicate (WP1.5). The file carries names and slugs, never this install's ids or secret values.

// ---- contract C5: the graph fragment and the export file ----

/** A sticky note on the canvas (WP3.3 draws and stores them); carried through export and paste as written. */
export interface StickyNote {
  id: string
  text: string
  color?: string
  position: { x: number; y: number }
  size?: { width: number; height: number }
}

/** What the canvas copies and pastes, and what an export holds as its graph. */
export interface GraphFragment {
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  notes?: StickyNote[]
  /** Builders whose nodes are all in the fragment. */
  groups?: NodeGroup[]
}

export const EXPORT_FORMAT = 'jeffi-workflow'
export const EXPORT_VERSION = 1

/** Workflow settings as exported: the error workflow is named by slug. */
export type ExportSettings = Omit<WorkflowSettings, 'errorWorkflowId'> & { errorWorkflow?: string }

export interface ExportRequires {
  agents: string[]
  lists: string[]
  templates: string[]
  workflows: string[]
  /** Names only, as {{secrets.NAME}} appears in the graph. */
  secrets: string[]
}

export interface WorkflowExport {
  format: typeof EXPORT_FORMAT
  v: typeof EXPORT_VERSION
  workflow: { name: string; description: string | null; settings: ExportSettings; graph: GraphFragment }
  requires: ExportRequires
}

/** Something in the file this install has no match for; the field is left empty in the draft. */
export interface Unresolved {
  kind: 'agent' | 'list' | 'workflow'
  name: string
  nodeId: string | null
  field: string
}

// ---- name <-> id maps ----

export interface RefMaps {
  agentSlugById: Map<string, string>
  agentIdBySlug: Map<string, string>
  listNameById: Map<string, string>
  listIdByName: Map<string, string>
  workflowSlugById: Map<string, string>
  workflowIdBySlug: Map<string, string>
}

export async function loadRefMaps(): Promise<RefMaps> {
  const pool = outreachPool()
  const [agents, lists, workflows] = await Promise.all([
    pool.query(`SELECT id, slug FROM outreach_skills WHERE tenant_id IS NULL AND archived_at IS NULL ORDER BY created_at DESC`),
    pool.query(`SELECT id, name FROM outreach_lists ORDER BY created_at DESC`),
    pool.query(`SELECT id, slug FROM workflows WHERE scope = 'outreach' AND archived_at IS NULL`),
  ])
  const m: RefMaps = { agentSlugById: new Map(), agentIdBySlug: new Map(), listNameById: new Map(), listIdByName: new Map(), workflowSlugById: new Map(), workflowIdBySlug: new Map() }
  for (const r of agents.rows ?? []) {
    m.agentSlugById.set(r.id, r.slug)
    if (!m.agentIdBySlug.has(r.slug)) m.agentIdBySlug.set(r.slug, r.id)
  }
  for (const r of lists.rows ?? []) {
    m.listNameById.set(r.id, r.name)
    if (!m.listIdByName.has(r.name)) m.listIdByName.set(r.name, r.id)
  }
  for (const r of workflows.rows ?? []) {
    m.workflowSlugById.set(r.id, r.slug)
    m.workflowIdBySlug.set(r.slug, r.id)
  }
  return m
}

// ---- pure conversion ----

type RefKind = 'skill' | 'agents' | 'list' | 'workflow' | 'workflows' | 'template' | 'sms_template'
const REF_KINDS = new Set<string>(['skill', 'agents', 'list', 'workflow', 'workflows', 'template', 'sms_template'])

/** The config fields of a node that point at something outside the graph, by the manifest's field kind. */
function refFields(n: WorkflowNode): { key: string; kind: RefKind }[] {
  const spec = nodeSpec(n.type)
  // The fields this node's operation shows (a key repeated per operation counts once); a loaded WhatsApp template picker is a template.
  return (spec ? visibleFields(spec, n.config ?? {}) : []).filter(f => REF_KINDS.has(refKind(f))).map(f => ({ key: f.key, kind: refKind(f) as RefKind }))
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const SECRET_RE = /\{\{\s*secrets\.([A-Za-z0-9_]+)/g

/** A graph as a file holds it: references by name, pinned outputs only when asked. Also lists what the graph needs. */
export function toPortable(graph: WorkflowGraph, maps: RefMaps, opts: { includePinned?: boolean } = {}): { graph: WorkflowGraph; requires: Omit<ExportRequires, 'workflows'> & { workflows: string[] } } {
  const req = { agents: new Set<string>(), lists: new Set<string>(), templates: new Set<string>(), workflows: new Set<string>(), secrets: new Set<string>() }
  const nodes = graph.nodes.map(n => {
    const config: Record<string, unknown> = { ...(n.config ?? {}) }
    for (const { key, kind } of refFields(n)) {
      const v = config[key]
      if (kind === 'skill') {
        const id = str(v)
        if (!id) continue
        const slug = maps.agentSlugById.get(id)
        if (slug) {
          config[key] = slug
          req.agents.add(slug)
        }
      } else if (kind === 'agents' && Array.isArray(v)) {
        config[key] = v.map(a => {
          const ref = str(a)
          const slug = maps.agentSlugById.get(ref) ?? ref
          if (slug) req.agents.add(slug)
          return slug
        })
      } else if (kind === 'list') {
        const name = maps.listNameById.get(str(v))
        if (name) {
          config[key] = name
          req.lists.add(name)
        }
      } else if (kind === 'workflow') {
        const slug = maps.workflowSlugById.get(str(v))
        if (slug) {
          config[key] = slug
          req.workflows.add(slug)
        }
      } else if (kind === 'workflows') {
        // An agent's tools: workflow ids → slugs.
        config[key] = (Array.isArray(v) ? v : []).map(w => {
          const slug = maps.workflowSlugById.get(str(w)) ?? str(w)
          if (slug) req.workflows.add(slug)
          return slug
        }).filter(Boolean)
      } else if (str(v)) req.templates.add(str(v))
    }
    const { pinned, ...rest } = n
    return { ...rest, config, ...(opts.includePinned && pinned ? { pinned } : {}) } as WorkflowNode
  })
  const text = JSON.stringify(nodes)
  for (const m of text.matchAll(SECRET_RE)) req.secrets.add(m[1])
  const sort = (s: Set<string>) => [...s].sort()
  // Builders are layout, but a copy keeps them.
  const groups = graph.groups?.length ? { groups: graph.groups.map(g => ({ ...g, nodes: [...g.nodes] })) } : {}
  return { graph: { ...(graph.engine ? { engine: graph.engine } : {}), ...(opts.includePinned && graph.pinData ? { pinData: graph.pinData } : {}), nodes, edges: graph.edges.map(e => ({ ...e })), ...groups }, requires: { agents: sort(req.agents), lists: sort(req.lists), templates: sort(req.templates), workflows: sort(req.workflows), secrets: sort(req.secrets) } }
}

/** The reverse: names to this install's ids. What has no match is emptied and reported. */
export function fromPortable(graph: WorkflowGraph, maps: RefMaps): { graph: WorkflowGraph; unresolved: Unresolved[] } {
  const unresolved: Unresolved[] = []
  const nodes = graph.nodes.map(n => {
    const config: Record<string, unknown> = { ...(n.config ?? {}) }
    for (const { key, kind } of refFields(n)) {
      const v = config[key]
      const miss = (k: Unresolved['kind'], name: string) => unresolved.push({ kind: k, name, nodeId: n.id, field: key })
      if (kind === 'skill') {
        const name = str(v)
        if (!name) continue
        // An id from this install passes through (a copy of a workflow from here).
        const id = maps.agentIdBySlug.get(name) ?? (maps.agentSlugById.has(name) ? name : '')
        config[key] = id
        if (!id) miss('agent', name)
      } else if (kind === 'agents' && Array.isArray(v)) {
        const keep: string[] = []
        for (const a of v) {
          const name = str(a)
          if (!name) continue
          if (maps.agentIdBySlug.has(name) || maps.agentSlugById.has(name)) keep.push(name)
          else miss('agent', name)
        }
        config[key] = keep
      } else if (kind === 'list') {
        const name = str(v)
        if (!name) continue
        const id = maps.listIdByName.get(name) ?? (maps.listNameById.has(name) ? name : '')
        config[key] = id
        if (!id) miss('list', name)
      } else if (kind === 'workflow') {
        const name = str(v)
        // A {{template}} picks the workflow at run time.
        if (!name || name.includes('{{')) continue
        const id = maps.workflowIdBySlug.get(name) ?? (maps.workflowSlugById.has(name) ? name : '')
        config[key] = id
        if (!id) miss('workflow', name)
      } else if (kind === 'workflows' && Array.isArray(v)) {
        const keep: string[] = []
        for (const w of v) {
          const name = str(w)
          if (!name) continue
          const id = maps.workflowIdBySlug.get(name) ?? (maps.workflowSlugById.has(name) ? name : '')
          if (id) keep.push(id)
          else miss('workflow', name)
        }
        config[key] = keep
      }
    }
    return { ...n, config }
  })
  return { graph: { ...(graph.engine ? { engine: graph.engine } : {}), ...(graph.pinData ? { pinData: graph.pinData } : {}), nodes, edges: graph.edges, ...(graph.groups?.length ? { groups: graph.groups } : {}) }, unresolved }
}

// ---- export ----

export async function exportWorkflow(id: string, opts: { includePinned?: boolean } = {}): Promise<WorkflowExport> {
  const w = await getWorkflowRow(id)
  if (!w) throw new WorkflowError('Workflow not found', 404)
  const maps = await loadRefMaps()
  const { graph, requires } = toPortable(w.draft_graph, maps, opts)
  const { errorWorkflowId, testNumbers: _tests, ...rest } = w.settings ?? {}
  void _tests
  const settings: ExportSettings = { ...rest }
  if (errorWorkflowId) {
    const slug = maps.workflowSlugById.get(errorWorkflowId)
    if (slug) {
      settings.errorWorkflow = slug
      if (!requires.workflows.includes(slug)) requires.workflows = [...requires.workflows, slug].sort()
    }
  }
  return {
    format: EXPORT_FORMAT,
    v: EXPORT_VERSION,
    workflow: { name: w.name, description: w.description, settings, graph: { ...(graph.engine ? { engine: graph.engine } : {}), ...(graph.pinData ? { pinData: graph.pinData } : {}), nodes: graph.nodes, edges: graph.edges, ...(graph.groups ? { groups: graph.groups } : {}) } },
    requires,
  }
}

// ---- import ----

export interface ImportInput {
  format: string
  v: number
  workflow: { name: string; description?: string | null; /** Ignored: files from before 2026-12 carry it. */ audience?: unknown; settings?: unknown; graph: unknown }
}

export interface ImportResult {
  workflow: WorkflowRowFull & DraftRev
  validation: GraphValidation
  unresolved: Unresolved[]
}

/** Checks the file, resolves its names here, and creates a draft. The draft may not validate; the editor shows why. */
export async function importWorkflow(file: ImportInput, actor: WorkflowActor): Promise<ImportResult> {
  if (file?.format !== EXPORT_FORMAT) throw new WorkflowError('This is not a Jeffi workflow file', 422)
  if (file.v !== EXPORT_VERSION) throw new WorkflowError(`Unsupported file version ${String(file.v).slice(0, 10)}`, 422)
  const src = file.workflow
  if (!src || typeof src !== 'object') throw new WorkflowError('The file has no workflow', 422)
  const cleaned = cleanGraph(src.graph)
  const ids = new Set<string>()
  for (const n of cleaned.nodes) {
    if (!n.id || !n.type) throw new WorkflowError('Every step in the file needs an id and a type', 422)
    if (ids.has(n.id)) throw new WorkflowError(`Step id used twice: ${n.id.slice(0, 40)}`, 422)
    ids.add(n.id)
  }
  const maps = await loadRefMaps()
  const { graph, unresolved } = fromPortable(cleaned, maps)
  const raw = (src.settings && typeof src.settings === 'object' && !Array.isArray(src.settings) ? src.settings : {}) as Record<string, unknown>
  const { errorWorkflow, errorWorkflowId: _drop, testNumbers: _tests, ...rest } = raw
  void _drop
  void _tests
  const settings = cleanSettings(rest)
  if (typeof errorWorkflow === 'string' && errorWorkflow) {
    const wid = maps.workflowIdBySlug.get(errorWorkflow)
    if (wid) settings.errorWorkflowId = wid
    else unresolved.push({ kind: 'workflow', name: errorWorkflow, nodeId: null, field: 'errorWorkflow' })
  }
  const workflow = await insertDraft(
    { name: src.name, description: src.description ? String(src.description).trim().slice(0, 500) : null, graph, settings },
    actor,
    { imported: true }
  )
  return { workflow, validation: validateGraph(graph, { toolNames: TOOL_NAMES }), unresolved }
}

// ---- duplicate ----

/** A new draft with the same graph and settings: new slug, unpublished, no webhook secret, nothing running. */
export async function duplicateWorkflow(id: string, actor: WorkflowActor): Promise<WorkflowRowFull & DraftRev> {
  const w = await getWorkflowRow(id)
  if (!w) throw new WorkflowError('Workflow not found', 404)
  return insertDraft(
    { name: `${w.name.slice(0, 92)} (copy)`, description: w.description, graph: w.draft_graph, settings: w.settings ?? {} },
    actor,
    { duplicateOf: id }
  )
}
