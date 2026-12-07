import { nodeSpec, type SubNodeKind } from './node-manifest'
import { isMainEdge, type NodeGroup, type WorkflowEdge, type WorkflowGraph, type WorkflowNode } from './types'

// Builders (docs/plans/WORKFLOW_BUILDER_NODES.md): a box around nodes that make one thing, like a call with its speech engines
// and AI Agent. Layout only: the engine, the validator and the dry run never read graph.groups, so a builder runs as the
// plain nodes inside it. Light: the editor and Ask AI both use this.

export interface BuilderPart {
  key: string
  type: string
  /** A sub-node: attached to the part `to` by an edge of `kind`. */
  attach?: { to: string; kind: SubNodeKind }
  /** A step that runs after another part: joined by a main edge from that part's `ok` exit. */
  after?: string
  /** Offset of the card's top-left from the first part's. */
  dx: number
  dy: number
}

export interface BuilderRecipe {
  label: string
  description: string
  parts: BuilderPart[]
}

// Three 168px sub-cards with 16px gaps, centred under a 224px call card.
const SPEECH_ROW = (main: string): BuilderPart[] => [
  { key: main, type: '', dx: 0, dy: 0 },
  { key: 'stt', type: 'voice.stt', attach: { to: main, kind: 'stt' }, dx: -156, dy: 200 },
  { key: 'agent', type: 'agent.voice', attach: { to: main, kind: 'agent' }, dx: 28, dy: 200 },
  { key: 'tts', type: 'voice.tts', attach: { to: main, kind: 'tts' }, dx: 212, dy: 200 },
]
const withMain = (type: string, key: string): BuilderPart[] => SPEECH_ROW(key).map(p => (p.key === key ? { ...p, type } : p))

// Showcase steps in a row, 224px cards with 96px between.
const STEPS = ['facts', 'copy', 'pictures', 'compose', 'qa']
const SHOWCASE_PARTS: BuilderPart[] = STEPS.map((k, i) => ({ key: k, type: `showcase.${k}`, ...(i ? { after: STEPS[i - 1] } : {}), dx: i * 320, dy: 0 }))

export const BUILDERS: Record<string, BuilderRecipe> = {
  'builder.call': {
    label: 'AI call',
    description: 'A Call with Speech-to-text, an AI Agent and Text-to-speech attached, in one builder.',
    parts: withMain('call.place', 'call'),
  },
  'builder.answer': {
    label: 'AI answer',
    description: 'Answer call with Speech-to-text, an AI Agent and Text-to-speech attached, in one builder.',
    parts: withMain('call.answer', 'answer'),
  },
  'builder.showcase': {
    label: 'Showcase site',
    description: 'Business facts, Write copy, Find pictures, Compose site and Design QA, wired in a row in one builder.',
    parts: SHOWCASE_PARTS,
  },
}

export const isBuilder = (type: string): boolean => Object.hasOwn(BUILDERS, type)

const MAX_GROUPS = 50
const MAX_LABEL = 80

/** The graph the engine runs: a builder is its plain nodes, so expanding one only drops the boxes. */
export function expandBuilders(graph: WorkflowGraph): WorkflowGraph {
  const { groups: _groups, ...rest } = graph
  return rest
}

export const groupOf = (graph: Pick<WorkflowGraph, 'groups'>, nodeId: string): NodeGroup | undefined => graph.groups?.find(g => g.nodes.includes(nodeId))

const freeId = (base: string, taken: Set<string>): string => {
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}_${i}`
    if (!taken.has(id)) return id
  }
}

const defaults = (type: string): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const f of nodeSpec(type)?.fields ?? []) if (f.default !== undefined) out[f.key] = Array.isArray(f.default) ? [...f.default] : f.default
  return out
}

/** A new builder of `kind` with its top-left part at `at`: the nodes, the sub-node edges and the group. Null for an unknown kind. */
export function instantiateBuilder(kind: string, graph: WorkflowGraph, at: { x: number; y: number }): { nodes: WorkflowNode[]; edges: WorkflowEdge[]; group: NodeGroup } | null {
  const recipe = BUILDERS[kind]
  if (!recipe) return null
  const taken = new Set(graph.nodes.map(n => n.id))
  const ids = new Map<string, string>()
  const nodes: WorkflowNode[] = []
  for (const p of recipe.parts) {
    const id = freeId(p.key, taken)
    taken.add(id)
    ids.set(p.key, id)
    nodes.push({ id, type: p.type, config: defaults(p.type), position: { x: at.x + p.dx, y: at.y + p.dy } })
  }
  const edges: WorkflowEdge[] = recipe.parts
    .filter(p => p.attach)
    .map(p => {
      const from = ids.get(p.key)!
      const to = ids.get(p.attach!.to)!
      return { id: `e_${from}_${p.attach!.kind}_${to}`, from, fromPort: p.attach!.kind, to, kind: p.attach!.kind }
    })
  for (const p of recipe.parts) {
    if (!p.after) continue
    const from = ids.get(p.after)!
    const to = ids.get(p.key)!
    edges.push({ id: `e_${from}_ok_${to}`, from, fromPort: 'ok', to })
  }
  const group: NodeGroup = { id: freeId('builder', new Set((graph.groups ?? []).map(g => g.id))), label: recipe.label, nodes: nodes.map(n => n.id) }
  return { nodes, edges, group }
}

/** The nodes that must share a builder with `ids`: each one's attached sub-nodes, and a sub-node's parent with all of its own. */
export function withAttached(graph: WorkflowGraph, ids: Iterable<string>): string[] {
  const subs = graph.edges.filter(e => !isMainEdge(e))
  const out = new Set<string>()
  const stack = [...ids]
  while (stack.length) {
    const id = stack.pop()!
    if (out.has(id)) continue
    out.add(id)
    for (const e of subs) {
      if (e.to === id && !out.has(e.from)) stack.push(e.from)
      if (e.from === id && !out.has(e.to)) stack.push(e.to)
    }
  }
  return graph.nodes.filter(n => out.has(n.id)).map(n => n.id)
}

/**
 * Puts `ids` (and what is attached to them) in one builder: the builder one of them is already in, else a new one.
 * They leave any other builder; a builder left empty goes. Returns the graph and the builder's id.
 */
export function groupNodes(graph: WorkflowGraph, ids: string[], label?: string): { graph: WorkflowGraph; groupId: string | null } {
  const members = withAttached(graph, ids)
  if (!members.length) return { graph, groupId: null }
  const groups = graph.groups ?? []
  const into = groups.find(g => g.nodes.some(id => members.includes(id)))
  const id = into?.id ?? freeId('builder', new Set(groups.map(g => g.id)))
  const rest = groups.map(g => (g.id === id ? g : { ...g, nodes: g.nodes.filter(n => !members.includes(n)) })).filter(g => g.id === id || g.nodes.length)
  const next = into
    ? rest.map(g => (g.id === id ? { ...g, nodes: [...new Set([...g.nodes, ...members])], ...(label?.trim() ? { label: label.trim().slice(0, MAX_LABEL) } : {}) } : g))
    : [...rest, { id, ...(label?.trim() ? { label: label.trim().slice(0, MAX_LABEL) } : {}), nodes: members }]
  return { graph: { ...graph, groups: next }, groupId: id }
}

/** Removes a builder; its nodes stay where they are. */
export function ungroup(graph: WorkflowGraph, groupId: string): WorkflowGraph {
  const groups = (graph.groups ?? []).filter(g => g.id !== groupId)
  return withGroups(graph, groups)
}

/** Takes nodes out of their builders (a builder left empty goes). */
export function removeFromGroups(graph: WorkflowGraph, nodeIds: Iterable<string>): WorkflowGraph {
  const drop = new Set(nodeIds)
  return withGroups(graph, (graph.groups ?? []).map(g => ({ ...g, nodes: g.nodes.filter(n => !drop.has(n)) })))
}

/** Drops members that are no longer nodes, and builders left empty. */
export function pruneGroups(graph: WorkflowGraph): WorkflowGraph {
  if (!graph.groups) return graph
  const ids = new Set(graph.nodes.map(n => n.id))
  const groups = graph.groups.map(g => ({ ...g, nodes: g.nodes.filter(n => ids.has(n)) }))
  if (groups.every((g, i) => g.nodes.length === graph.groups![i].nodes.length) && groups.every(g => g.nodes.length)) return graph
  return withGroups(graph, groups)
}

const withGroups = (graph: WorkflowGraph, groups: NodeGroup[]): WorkflowGraph => {
  const kept = groups.filter(g => g.nodes.length)
  const { groups: _old, ...rest } = graph
  return kept.length ? { ...rest, groups: kept } : rest
}

/** Builders as stored: bounded, members that are nodes, each node in one builder at most; omitted when there are none. */
export function cleanGroups(raw: unknown, nodeIds: Iterable<string>): Pick<WorkflowGraph, 'groups'> {
  if (!Array.isArray(raw) || !raw.length) return {}
  const known = new Set(nodeIds)
  const placed = new Set<string>()
  const seen = new Set<string>()
  const groups: NodeGroup[] = []
  for (const g of raw.slice(0, MAX_GROUPS)) {
    if (!g || typeof g !== 'object' || Array.isArray(g)) continue
    const r = g as Record<string, unknown>
    const id = String(r.id ?? '').slice(0, 60)
    if (!id || seen.has(id)) continue
    const nodes = (Array.isArray(r.nodes) ? r.nodes : []).map(String).filter(n => known.has(n) && !placed.has(n))
    if (!nodes.length) continue
    seen.add(id)
    for (const n of nodes) placed.add(n)
    groups.push({ id, ...(typeof r.label === 'string' && r.label.trim() ? { label: r.label.trim().slice(0, MAX_LABEL) } : {}), nodes: [...new Set(nodes)] })
  }
  return groups.length ? { groups } : {}
}
