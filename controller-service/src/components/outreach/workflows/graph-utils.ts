import { Bot, CalendarDays, Clock, Database, GitBranch, MessageSquare, Phone, Plug, Shuffle, ShoppingBag, Sparkles, UserCog, Users, Wrench, Zap, type LucideIcon } from 'lucide-react'
import type { useTranslations } from 'next-intl'
import { attachableAs, fieldVisible, NODE_MANIFEST, nodePortLabel, nodePorts, nodeSpec, type FieldSpec, type NodeCategory } from '@controller/lib/outreach/workflows/node-manifest'
import { nodeSummary } from '@controller/lib/outreach/workflows/library/summaries'
import { humanize, isLeadWorkflow, LEAD_KEYS, leadFlagNames, workflowInputs } from '@controller/lib/outreach/workflows/inputs'
import { isMainEdge, type EdgeKind, type NodeGroup, type WorkflowEdge, type WorkflowGraph, type WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { copyGroup, pruneGroups } from '@controller/lib/outreach/workflows/builders'
import type { GraphFragment, StickyNote } from '@controller/lib/outreach/workflows/portable'
import { textKey, type NodeText } from './node-text'
import { NODE_WIDTH, nodeHeight, SUB_WIDTH } from './canvas/layout'
import { stableJson } from './types'

export const CATEGORY_LABEL: Record<NodeCategory, string> = {
  trigger: 'Triggers', message: 'Messages', voice: 'Voice', wait: 'Waiting', logic: 'Logic', flow: 'Flow', data: 'Data', ai: 'AI', people: 'People', store: 'Store', showcase: 'Showcase', contact: 'Contact', integration: 'Integrations', google: 'Google', tool: 'Tools',
}

export const CATEGORY_ICON: Record<NodeCategory, LucideIcon> = {
  trigger: Zap, message: MessageSquare, voice: Phone, wait: Clock, logic: GitBranch, flow: Shuffle, data: Database, ai: Bot, people: Users, store: ShoppingBag, showcase: Sparkles, contact: UserCog, integration: Plug, google: CalendarDays, tool: Wrench,
}

// Literal class strings so Tailwind sees them: a stripe/border colour, a soft icon tile.
export const CATEGORY_STYLE: Record<NodeCategory, { stripe: string; tile: string }> = {
  trigger: { stripe: 'border-s-emerald-500', tile: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' },
  message: { stripe: 'border-s-blue-500', tile: 'bg-blue-500/15 text-blue-700 dark:text-blue-400' },
  voice: { stripe: 'border-s-violet-500', tile: 'bg-violet-500/15 text-violet-700 dark:text-violet-400' },
  wait: { stripe: 'border-s-amber-500', tile: 'bg-amber-500/15 text-amber-700 dark:text-amber-400' },
  logic: { stripe: 'border-s-border-secondary', tile: 'bg-surface-secondary text-foreground-secondary' },
  flow: { stripe: 'border-s-indigo-500', tile: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-400' },
  data: { stripe: 'border-s-cyan-500', tile: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-400' },
  people: { stripe: 'border-s-rose-500', tile: 'bg-rose-500/15 text-rose-700 dark:text-rose-400' },
  store: { stripe: 'border-s-lime-500', tile: 'bg-lime-500/15 text-lime-700 dark:text-lime-400' },
  ai: { stripe: 'border-s-fuchsia-500', tile: 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-400' },
  showcase: { stripe: 'border-s-pink-500', tile: 'bg-pink-500/15 text-pink-700 dark:text-pink-400' },
  contact: { stripe: 'border-s-teal-500', tile: 'bg-teal-500/15 text-teal-700 dark:text-teal-400' },
  integration: { stripe: 'border-s-orange-500', tile: 'bg-orange-500/15 text-orange-700 dark:text-orange-400' },
  google: { stripe: 'border-s-red-500', tile: 'bg-red-500/15 text-red-700 dark:text-red-400' },
  tool: { stripe: 'border-s-sky-500', tile: 'bg-sky-500/15 text-sky-700 dark:text-sky-400' },
}

export const GRID = 16
export const EMPTY_GRAPH: WorkflowGraph = { nodes: [], edges: [] }

export const nodeLabel = (n: Pick<WorkflowNode, 'type' | 'label'>) => n.label?.trim() || nodeSpec(n.type)?.label || n.type

export { nodeSummary }

/** Every node that can reach `nodeId` by edges, nearest first. */
function upstreamOf(graph: WorkflowGraph, nodeId: string): string[] {
  const seen = new Set<string>([nodeId])
  const order: string[] = []
  let layer = [nodeId]
  while (layer.length) {
    const next: string[] = []
    for (const id of layer) for (const e of graph.edges) if (isMainEdge(e) && e.to === id && !seen.has(e.from)) {
      seen.add(e.from)
      order.push(e.from)
      next.push(e.from)
    }
    layer = next
  }
  return order
}

/** The words of an input path's label; English unless the caller passes its own. */
export interface PathWords {
  previousStep: (key: string) => string
  output: (node: string) => string
  runValue: string
  runId: string
  nodeName: (n: Pick<WorkflowNode, 'type' | 'label'>) => string
  lead: (field: string) => string
  leadFlag: (flag: string) => string
}

const PATH_WORDS: PathWords = { previousStep: key => `Previous step: ${key}`, output: node => `${node}: output`, runValue: 'Run value', runId: 'Run id', nodeName: nodeLabel, lead: field => `Lead: ${field}`, leadFlag: flag => `Lead flag: ${flag}` }

/**
 * `{{...}}` paths a parameter can use: the declared inputs, the lead's facts as `lead`, the previous node's output as
 * `json`, every earlier node's output as `nodes.<id>`, then vars and the run id.
 */
export function inputPaths(graph: WorkflowGraph, nodeId?: string, words: PathWords = PATH_WORDS): { label: string; path: string }[] {
  const out: { label: string; path: string }[] = []
  for (const i of workflowInputs(graph)) out.push({ label: i.label ?? humanize(i.name), path: `{{input.${i.name}}}` })
  // What the person said beats the input: lead.* for a run about a lead.
  if (isLeadWorkflow(graph)) {
    for (const k of LEAD_KEYS) out.push({ label: words.lead(humanize(k)), path: `{{lead.${k}}}` })
    for (const k of leadFlagNames(graph)) out.push({ label: words.leadFlag(humanize(k)), path: `{{lead.flags.${k}}}` })
  }
  if (nodeId) {
    const byId = new Map(graph.nodes.map(n => [n.id, n]))
    const up = upstreamOf(graph, nodeId)
    for (const e of graph.edges) {
      if (!isMainEdge(e) || e.to !== nodeId) continue
      const from = byId.get(e.from)
      for (const o of (from && nodeSpec(from.type)?.outputs) || []) out.push({ label: words.previousStep(o.key), path: `{{json.${o.key}}}` })
    }
    for (const id of up) {
      const n = byId.get(id)
      if (!n || isTrigger(n)) continue
      const keys = nodeSpec(n.type)?.outputs ?? []
      if (!keys.length) out.push({ label: words.output(words.nodeName(n)), path: `{{nodes.${id}.}}` })
      for (const o of keys) out.push({ label: `${words.nodeName(n)}: ${o.key}`, path: `{{nodes.${id}.${o.key}}}` })
    }
  }
  out.push({ label: words.runValue, path: '{{vars.}}' }, { label: words.runId, path: '{{run.id}}' })
  return out
}

const copyDefault = (v: unknown) => (Array.isArray(v) ? [...v] : v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v)

/**
 * `config` with the default of every field that has none yet. A key the manifest repeats (n8n's operation, once per
 * resource) takes the default of the field that shows, so those are filled in order. Run again after a resource or
 * operation change.
 */
export function fillDefaults(type: string, config: Record<string, unknown> = {}): Record<string, unknown> {
  const fields = nodeSpec(type)?.fields ?? []
  const out = { ...config }
  const repeated = new Set(fields.filter((f, i) => fields.findIndex(x => x.key === f.key) !== i).map(f => f.key))
  const empty = (k: string) => out[k] === undefined || ((k === 'resource' || k === 'operation') && out[k] === '')
  for (let pass = 0; pass < 3; pass++) {
    let changed = false
    for (const f of fields) {
      if (f.default === undefined || !empty(f.key) || (repeated.has(f.key) && !fieldVisible(f, out, fields))) continue
      out[f.key] = copyDefault(f.default)
      changed = true
    }
    if (!changed) break
  }
  return out
}

export const defaultConfig = (type: string, preset: Record<string, unknown> = {}): Record<string, unknown> => fillDefaults(type, preset)

export function newNodeId(type: string, taken: Iterable<string>): string {
  const base = type.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '')
  const used = new Set(taken)
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}_${i}`
    if (!used.has(id)) return id
  }
}

export const snap = (v: number) => Math.round(v / GRID) * GRID

/** A new node; `preset` is what the palette entry fixes (an app action's resource and operation). */
export function makeNode(type: string, taken: Iterable<string>, at: { x: number; y: number }, preset: Record<string, unknown> = {}): WorkflowNode {
  return { id: newNodeId(type, taken), type, config: defaultConfig(type, preset), position: { x: snap(at.x), y: snap(at.y) } }
}

export const edgeId = (from: string, port: string, to: string) => `e_${from}_${port}_${to}`

/** Replaces any edge leaving the same port (one edge per source port), then adds this one. */
export function connectEdge(edges: WorkflowEdge[], from: string, fromPort: string, to: string): WorkflowEdge[] {
  if (from === to) return edges
  return [...edges.filter(e => !(isMainEdge(e) && e.from === from && e.fromPort === fromPort)), { id: edgeId(from, fromPort, to), from, fromPort, to }]
}

/** Drops edges whose source port no longer exists after a config edit (switch cases, classify labels). */
export function pruneEdges(graph: WorkflowGraph): WorkflowGraph {
  const ports = new Map(graph.nodes.map(n => [n.id, new Set(nodePorts(n))]))
  const edges = graph.edges.filter(e => (isMainEdge(e) ? ports.get(e.from)?.has(e.fromPort) : ports.has(e.from)) && ports.has(e.to))
  return edges.length === graph.edges.length ? graph : { ...graph, edges }
}

export function removeNode(graph: WorkflowGraph, id: string): WorkflowGraph {
  return pruneGroups({ ...graph, nodes: graph.nodes.filter(n => n.id !== id), edges: graph.edges.filter(e => e.from !== id && e.to !== id) })
}

export const isTrigger = (n: Pick<WorkflowNode, 'type'>) => !!nodeSpec(n.type)?.trigger

export const triggerOf = (g: WorkflowGraph | null | undefined) => g?.nodes.find(isTrigger)

export const TRIGGER_NAME: Record<string, string> = {
  'trigger.manual': 'Manual', 'trigger.list': 'List', 'trigger.event': 'Event', 'trigger.webhook': 'Webhook',
}

/** Every node type the palette and the search can offer (retired ones left out); `words` translates, `english` keeps the manifest's words searchable. */
export const paletteEntries = (words?: Pick<NodeText, 'label' | 'description'>) => Object.entries(NODE_MANIFEST).filter(([, spec]) => !spec.deprecated).map(([type, spec]) => ({
  type,
  ...spec,
  english: [spec.label, spec.description],
  ...(words ? { label: words.label(type), description: words.description(type) } : {}),
}))
export type { FieldSpec }

// Config keys whose entries the user types and that become exits.
const TYPED_PORT_KEYS = ['cases', 'labels', 'buttons', 'agents', 'branches']

/** A port's name for display. An exit typed into the node's own config is data and stays as written. */
// i18n-keys: controller.workflows.ports.*
export function portName(node: Pick<WorkflowNode, 'type' | 'config'> | undefined, port: string, t: ReturnType<typeof useTranslations<'controller.workflows'>>): string {
  const renamed = node ? nodePortLabel(node, port) : port
  if (renamed !== port) return renamed
  const config: Record<string, unknown> = typeof nodeSpec(node?.type ?? '')?.ports === 'function' ? node?.config ?? {} : {}
  const typed = TYPED_PORT_KEYS.some(k => {
    const list = config[k]
    return Array.isArray(list) && list.some(v => typeof v === 'string' && v.trim() === port)
  })
  const key = `ports.${textKey(port)}`
  return !typed && t.has(key) ? t(key) : port
}

// ---- WP3.3 canvas: clipboard fragments, insert on an edge, stale tracking ----

export const FRAGMENT_FORMAT = 'jeffi-workflow-fragment'

/** The nodes (with the edges between them) and notes picked, as the fragment the clipboard carries (contract C5). */
export function fragmentOf(graph: WorkflowGraph, nodeIds: Iterable<string>, noteIds: Iterable<string> = []): GraphFragment {
  const ids = new Set(nodeIds)
  const notes = new Set(noteIds)
  const picked = (graph.notes ?? []).filter(n => notes.has(n.id))
  // A builder travels when all of its nodes do.
  const groups = (graph.groups ?? []).filter(g => g.nodes.every(id => ids.has(id)))
  return {
    nodes: graph.nodes.filter(n => ids.has(n.id)),
    edges: graph.edges.filter(e => ids.has(e.from) && ids.has(e.to)),
    ...(picked.length ? { notes: picked } : {}),
    ...(groups.length ? { groups } : {}),
  }
}

export const fragmentText = (f: GraphFragment) => JSON.stringify({ format: FRAGMENT_FORMAT, v: 1, ...f })

/** A fragment from clipboard text: the canvas's own JSON or a bare { nodes, edges }. Anything else is null. */
export function parseFragment(text: string): GraphFragment | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (r.format !== undefined && r.format !== FRAGMENT_FORMAT) return null
  if (!Array.isArray(r.nodes) || !r.nodes.every(n => n && typeof n === 'object' && typeof (n as WorkflowNode).id === 'string' && typeof (n as WorkflowNode).type === 'string')) return null
  const edges = Array.isArray(r.edges) ? (r.edges as WorkflowEdge[]).filter(e => e && typeof e.from === 'string' && typeof e.to === 'string') : []
  const notes = Array.isArray(r.notes) ? (r.notes as StickyNote[]).filter(n => n && typeof n.id === 'string') : []
  const groups = Array.isArray(r.groups) ? (r.groups as NodeGroup[]).filter(g => g && typeof g.id === 'string' && Array.isArray(g.nodes)) : []
  if (!r.nodes.length && !notes.length) return null
  return { nodes: r.nodes as WorkflowNode[], edges, ...(notes.length ? { notes } : {}), ...(groups.length ? { groups } : {}) }
}

const noteId = (taken: Set<string>) => {
  for (let i = 1; ; i++) if (!taken.has(`note_${i}`)) return `note_${i}`
}

/**
 * Adds a fragment to a graph with fresh ids, moved by `offset`. Edges keep only ends inside the fragment. A second
 * trigger is left out (a workflow has one). Returns the new graph and the new node and note ids.
 */
export function pasteFragment(graph: WorkflowGraph, fragment: GraphFragment, offset = { x: GRID * 2, y: GRID * 2 }): { graph: WorkflowGraph; nodeIds: string[]; noteIds: string[] } {
  // An items (n8n-style) workflow may hold several triggers; the older engine has one.
  const items = graph.engine === 'items'
  const hasTrigger = !items && !!triggerOf(graph)
  const taken = new Set(graph.nodes.map(n => n.id))
  const labels = new Set(graph.nodes.map(n => n.label?.trim()).filter(Boolean) as string[])
  const map = new Map<string, string>()
  const nodes: WorkflowNode[] = []
  for (const n of fragment.nodes) {
    if (hasTrigger && isTrigger(n)) continue
    const id = newNodeId(n.type, taken)
    taken.add(id)
    map.set(n.id, id)
    // $('Name') needs unique names: a clash gets a number, as n8n does (Set → Set1).
    let label = n.label?.trim()
    if (items && label && labels.has(label)) {
      const stem = label.replace(/\d+$/, '')
      let i = 1
      while (labels.has(`${stem}${i}`)) i++
      label = `${stem}${i}`
    }
    if (label) labels.add(label)
    nodes.push({ ...n, id, ...(label !== undefined ? { label } : {}), position: { x: snap((n.position?.x ?? 0) + offset.x), y: snap((n.position?.y ?? 0) + offset.y) } })
  }
  const edges: WorkflowEdge[] = []
  for (const e of fragment.edges) {
    const from = map.get(e.from)
    const to = map.get(e.to)
    if (from && to) edges.push({ id: edgeId(from, e.fromPort, to), from, fromPort: e.fromPort, to, ...(e.toPort ? { toPort: e.toPort } : {}), ...(e.kind ? { kind: e.kind } : {}) })
  }
  const noteTaken = new Set((graph.notes ?? []).map(n => n.id))
  const notes: StickyNote[] = []
  for (const n of fragment.notes ?? []) {
    const id = noteId(noteTaken)
    noteTaken.add(id)
    notes.push({ ...n, id, position: { x: snap((n.position?.x ?? 0) + offset.x), y: snap((n.position?.y ?? 0) + offset.y) } })
  }
  const next: WorkflowGraph = { ...graph, nodes: [...graph.nodes, ...nodes], edges: [...graph.edges, ...edges] }
  if (notes.length || graph.notes) next.notes = [...(graph.notes ?? []), ...notes]
  const groupTaken = new Set((graph.groups ?? []).map(g => g.id))
  const groups: NodeGroup[] = []
  for (const g of fragment.groups ?? []) {
    const id = newNodeId('builder', groupTaken)
    const copy = copyGroup(g, id, map, nodes)
    if (!copy) continue
    groupTaken.add(id)
    groups.push(copy)
  }
  if (groups.length) next.groups = [...(graph.groups ?? []), ...groups]
  return { graph: next, nodeIds: nodes.map(n => n.id), noteIds: notes.map(n => n.id) }
}

/** Puts `node` on an existing edge: from -> node -> to, the node's first exit going on to the old target. */
export function insertOnEdge(graph: WorkflowGraph, edgeId_: string, node: WorkflowNode): WorkflowGraph {
  const e = graph.edges.find(x => x.id === edgeId_)
  if (!e || !isMainEdge(e)) return graph
  const a = graph.nodes.find(n => n.id === e.from)
  const b = graph.nodes.find(n => n.id === e.to)
  const at = a && b ? { x: snap((a.position.x + b.position.x) / 2), y: snap((a.position.y + b.position.y) / 2) } : node.position
  const placed = { ...node, position: at }
  const out = nodePorts(placed)[0]
  const edges = graph.edges.filter(x => x.id !== edgeId_)
  edges.push({ id: edgeId(e.from, e.fromPort, placed.id), from: e.from, fromPort: e.fromPort, to: placed.id })
  if (out && !isTrigger(placed) && !nodeSpec(placed.type)?.subNode) edges.push({ id: edgeId(placed.id, out, e.to), from: placed.id, fromPort: out, to: e.to })
  return { ...graph, nodes: [...graph.nodes, placed], edges }
}

/** Every node reachable from `ids` by edges, the starting ones included. */
export function downstreamOf(graph: Pick<WorkflowGraph, 'edges'>, ids: Iterable<string>): Set<string> {
  const out = new Set(ids)
  const queue = [...out]
  while (queue.length) {
    const cur = queue.pop()!
    for (const e of graph.edges) if (isMainEdge(e) && e.from === cur && !out.has(e.to)) {
      out.add(e.to)
      queue.push(e.to)
    }
  }
  return out
}

const sig = (n: WorkflowNode) => stableJson({ t: n.type, l: n.label, c: n.config, s: n.settings, d: n.disabled })

/** Nodes whose own work changed between two drafts (not moves or pins), added or rewired ones included, and everything after them. */
export function changedNodeIds(prev: WorkflowGraph, next: WorkflowGraph): Set<string> {
  const before = new Map(prev.nodes.map(n => [n.id, n]))
  const into = (g: WorkflowGraph, id: string) => g.edges.filter(e => e.to === id).map(e => `${e.from}:${e.fromPort}`).sort().join(',')
  const changed: string[] = []
  for (const n of next.nodes) {
    const was = before.get(n.id)
    if (!was || sig(was) !== sig(n) || into(prev, n.id) !== into(next, n.id)) changed.push(n.id)
  }
  // A changed sub-node changes what its parent does: the agent, then the call, count as changed too.
  for (let i = 0; i < changed.length; i++) for (const e of next.edges) if (!isMainEdge(e) && e.from === changed[i] && !changed.includes(e.to)) changed.push(e.to)
  return changed.length ? downstreamOf(next, changed) : new Set()
}

/** The first free exit of a node, for "add after this node". */
export function freePort(graph: WorkflowGraph, id: string): string | null {
  const n = graph.nodes.find(x => x.id === id)
  if (!n) return null
  return nodePorts(n).find(p => !graph.edges.some(e => isMainEdge(e) && e.from === id && e.fromPort === p)) ?? null
}

// ---- sub-nodes: agents and tools that attach to a parent (infra/docs/plans/WORKFLOW_CALL_AGENT_TOOLS.md) ----

export type SubKind = Exclude<EdgeKind, 'main'>
export const SUB_PREFIX = 'sub:'
export const SLOT_PREFIX = 'slot:'
/** What a sub-node's Inspector summary and a refused connection need to say. */
export type ConnectRefusal = 'self' | 'kind' | 'main' | 'full' | 'attached' | 'wired'

export const subKindOf = (type: string): SubKind | null => nodeSpec(type)?.subNode ?? null
export const slotsOf = (type: string): [SubKind, number | null][] => Object.entries(nodeSpec(type)?.slots ?? {}) as [SubKind, number | null][]
export const subEdges = (edges: readonly WorkflowEdge[]) => edges.filter(e => !isMainEdge(e))

/**
 * The kinds a node can hang under a parent as (attachableAs): its own sub-node kind, `tool` for any app action, `agent` for the
 * AI Agent. One node can be both a step and a sub-node; it is one or the other at a time.
 */
export function attachKinds(node: Pick<WorkflowNode, 'type' | 'config'>): SubKind[] {
  const spec = nodeSpec(node.type)
  if (!spec) return []
  return (['agent', 'tool', 'stt', 'tts', 'model', 'memory', 'output'] as const).filter(k => attachableAs(spec, node.config ?? {}, k))
}

/** The parent a node hangs under, if any: it leaves by an edge that is not a main one. */
export const hangsUnder = (edges: readonly WorkflowEdge[], id: string): boolean => edges.some(e => !isMainEdge(e) && e.from === id)

/**
 * Drawn as a small sub-card: a sub-node type with no exits (a chat model, a tool), or any node that hangs under a parent.
 * A sub-node type with exits (an AI Agent that is also a step) is a full card until something takes it.
 */
export function isSubCard(node: Pick<WorkflowNode, 'id' | 'type' | 'config'>, edges: readonly WorkflowEdge[]): boolean {
  return hangsUnder(edges, node.id) || (!!subKindOf(node.type) && nodePorts(node).length === 0)
}

/** Card height: a sub-node is compact; a node with slots (a call, an AI Agent) has a footer row for them. */
export const SUB_HEIGHT = 56
export const cardHeight = (n: Pick<WorkflowNode, 'id' | 'type' | 'config'>, edges: readonly WorkflowEdge[] = []) => (isSubCard(n, edges) ? SUB_HEIGHT : nodeHeight(nodePorts(n).length)) + (slotsOf(n.type).length ? 20 : 0)

// ---- builders (infra/docs/plans/WORKFLOW_BUILDER_NODES.md): one box around their nodes ----

export const GROUP_PREFIX = 'group:'
export const GROUP_PAD = 16
export const GROUP_HEADER = 32

/** A builder's box: its members' bounds, with room around them and a header row on top. Null when it has no nodes. */
export function groupBox(graph: Pick<WorkflowGraph, 'nodes'> & { edges?: readonly WorkflowEdge[] }, g: NodeGroup): { x: number; y: number; width: number; height: number } | null {
  const ns = graph.nodes.filter(n => g.nodes.includes(n.id))
  if (!ns.length) return null
  const edges = graph.edges ?? []
  const width = (n: WorkflowNode) => (isSubCard(n, edges) ? SUB_WIDTH : NODE_WIDTH)
  const minX = Math.min(...ns.map(n => n.position.x))
  const minY = Math.min(...ns.map(n => n.position.y))
  const maxX = Math.max(...ns.map(n => n.position.x + width(n)))
  const maxY = Math.max(...ns.map(n => n.position.y + cardHeight(n, edges)))
  return { x: minX - GROUP_PAD, y: minY - GROUP_PAD - GROUP_HEADER, width: maxX - minX + GROUP_PAD * 2, height: maxY - minY + GROUP_PAD * 2 + GROUP_HEADER }
}

/** The builder whose box holds the point, innermost (smallest) first. */
export function groupAt(graph: WorkflowGraph, at: { x: number; y: number }): NodeGroup | undefined {
  const hits = (graph.groups ?? []).map(g => ({ g, b: groupBox(graph, g) })).filter(h => h.b && at.x >= h.b.x && at.x <= h.b.x + h.b.width && at.y >= h.b.y && at.y <= h.b.y + h.b.height)
  return hits.sort((a, b) => a.b!.width * a.b!.height - b.b!.width * b.b!.height)[0]?.g
}

/** Why dragging `c` is refused, or null when it is fine. Main-to-main connections are not judged here. */
export function connectRefusal(graph: WorkflowGraph, c: { source?: string | null; target?: string | null; sourceHandle?: string | null; targetHandle?: string | null }): ConnectRefusal | null {
  if (!c.source || !c.target) return null
  if (c.source === c.target) return 'self'
  const fromSub = !!c.sourceHandle?.startsWith(SUB_PREFIX)
  const toSlot = !!c.targetHandle?.startsWith(SLOT_PREFIX)
  if (fromSub !== toSlot) return 'main'
  if (!fromSub) return null
  const kind = c.sourceHandle!.slice(SUB_PREFIX.length) as SubKind
  const source = graph.nodes.find(n => n.id === c.source)
  const target = graph.nodes.find(n => n.id === c.target)
  if (kind !== c.targetHandle!.slice(SLOT_PREFIX.length) || !source || !target || !attachKinds(source).includes(kind)) return 'kind'
  const slots = nodeSpec(target.type)?.slots
  if (!slots || !(kind in slots)) return 'kind'
  if (subEdges(graph.edges).some(e => e.from === c.source)) return 'attached'
  // A step that is in the flow stays a step: take it out of the flow first (a pure sub-node never has main edges).
  if (graph.edges.some(e => isMainEdge(e) && (e.from === c.source || e.to === c.source))) return 'wired'
  const max = slots[kind]
  if (max != null && graph.edges.filter(e => e.kind === kind && e.to === c.target).length >= max) return 'full'
  return null
}

export const connectSubEdge = (edges: WorkflowEdge[], from: string, kind: SubKind, to: string): WorkflowEdge[] => [...edges, { id: edgeId(from, kind, to), from, fromPort: kind, to, kind }]

/** The sub-nodes attached to `parentId` (of `kind`, when given), in edge order. */
export const attachedTo = (graph: WorkflowGraph, parentId: string, kind?: SubKind): WorkflowNode[] =>
  graph.edges.filter(e => !isMainEdge(e) && e.to === parentId && (!kind || e.kind === kind)).map(e => graph.nodes.find(n => n.id === e.from)).filter((n): n is WorkflowNode => !!n)

/** The parent a sub-node hangs under. */
export const parentOf = (graph: WorkflowGraph, id: string): WorkflowNode | undefined => {
  const e = graph.edges.find(x => !isMainEdge(x) && x.from === id)
  return e && graph.nodes.find(n => n.id === e.to)
}

/** A sub-node's title: its saved name, the configured name of an http or workflow tool, a tool node's tool name, else the manifest label with its operation. */
export function subNodeTitle(n: Pick<WorkflowNode, 'type' | 'label' | 'config'>, words: Pick<NodeText, 'name'> & Partial<Pick<NodeText, 'title'>>): string {
  const saved = n.label?.trim()
  const spec = nodeSpec(n.type)
  const key = spec?.subNode === 'tool' && !spec.builtinTool ? 'name' : spec?.usableAsTool ? 'toolName' : ''
  const named = key && typeof n.config?.[key] === 'string' ? (n.config[key] as string).trim() : ''
  return saved && saved !== spec?.label ? saved : named || (words.title ? words.title(n) : words.name(n.type, n.label))
}

/** Edge props React Flow needs for a sub-node edge: dashed, muted, no arrowhead, no label. */
export const subEdgeProps = (e: WorkflowEdge) => ({
  id: e.id, source: e.from, sourceHandle: `${SUB_PREFIX}${e.kind}`, target: e.to, targetHandle: `${SLOT_PREFIX}${e.kind}`,
  style: { stroke: 'var(--color-foreground-muted)', strokeWidth: 1.5, strokeDasharray: '5 4' }, selectable: true,
})
