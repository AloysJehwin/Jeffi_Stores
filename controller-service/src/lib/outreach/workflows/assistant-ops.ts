import { groupNodes, instantiateBuilder, isBuilder, pruneGroups, ungroup } from './builders'
import { nodePorts, nodeSpec, type SubNodeKind } from './node-manifest'
import { EDGE_KINDS, edgeKind, isMainEdge, type EdgeKind, type NodeSettings, type WorkflowEdge, type WorkflowGraph, type WorkflowNode } from './types'

// The edits the workflow assistant may propose, applied to a copy of the graph. Pure: no DB, no AI.

export type AssistantOp =
  | { op: 'updateNode'; id: string; label?: string; config?: Record<string, unknown>; settings?: Record<string, unknown> | null }
  | { op: 'addNode'; id?: string; type: string; label?: string; config?: Record<string, unknown>; after?: { from: string; port: string }; attachTo?: { node: string; kind: SubNodeKind } }
  | { op: 'removeNode'; id: string }
  | { op: 'connect'; from: string; port: string; to: string; kind?: EdgeKind }
  | { op: 'disconnect'; from: string; port: string; to: string }
  | { op: 'addBuilder'; builder: string; after?: { from: string; port: string } }
  | { op: 'group'; nodes: string[]; label?: string; description?: string }
  | { op: 'ungroup'; group: string }

export interface OpResult {
  op: AssistantOp['op']
  /** The node the op touched or made. */
  node?: string
  summary: string
}
export interface RejectedOp {
  op: unknown
  reason: string
}

const COL = 320
const ROW = 120
const BOX_W = 224

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const eid = (from: string, port: string, to: string) => `e_${from}_${port}_${to}`
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function freeId(want: string | undefined, type: string, taken: Set<string>): string {
  const base = (want || type).replace(/[^a-z0-9_]+/gi, '_').replace(/^_|_$/g, '').slice(0, 56) || 'node'
  if (!taken.has(base)) return base
  for (let i = 2; ; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`
}

/** Right of (x, y), moved down until it overlaps no other card. */
function place(nodes: WorkflowNode[], at: { x: number; y: number }): { x: number; y: number } {
  const p = { x: Math.round(at.x), y: Math.round(at.y) }
  while (nodes.some(n => Math.abs(n.position.x - p.x) < BOX_W && Math.abs(n.position.y - p.y) < ROW)) p.y += ROW
  return p
}

function mergeConfig(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out = { ...base }
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k]
    else out[k] = v
  }
  return out
}

/** Drops main edges whose exit is gone after a config change (switch cases, classify labels). */
function pruneMain(g: WorkflowGraph, id: string): number {
  const n = g.nodes.find(x => x.id === id)
  if (!n) return 0
  const ports = new Set(nodePorts(n))
  const before = g.edges.length
  g.edges = g.edges.filter(e => !(e.from === id && isMainEdge(e) && !ports.has(e.fromPort)))
  return before - g.edges.length
}

type Ctx = { g: WorkflowGraph; /** Agent slug -> id, for a builder that names one. */ agents?: Record<string, string> }
const find = (c: Ctx, id: unknown) => (typeof id === 'string' ? c.g.nodes.find(n => n.id === id) : undefined)

function link(c: Ctx, from: WorkflowNode, port: string, to: WorkflowNode, kind: EdgeKind): string | null {
  if (from.id === to.id) return 'A node cannot connect to itself'
  const fs = nodeSpec(from.type)
  const ts = nodeSpec(to.type)
  if (kind === 'main') {
    if (fs?.subNode) return `${from.id} is a sub-node: attach it with kind "${fs.subNode}"`
    if (ts?.trigger) return `${to.id} is a trigger and takes no incoming connection`
    if (ts?.subNode) return `${to.id} is a sub-node: it attaches to a parent, it is not a step`
    if (!nodePorts(from).includes(port)) return `${from.id} has no exit "${port}" (exits: ${nodePorts(from).join(', ') || 'none'})`
    if (c.g.edges.some(e => isMainEdge(e) && e.from === from.id && e.fromPort === port && e.to === to.id)) return 'Already connected'
    c.g.edges = c.g.edges.filter(e => !(isMainEdge(e) && e.from === from.id && e.fromPort === port))
    c.g.edges.push({ id: eid(from.id, port, to.id), from: from.id, fromPort: port, to: to.id })
    return null
  }
  if (fs?.subNode !== kind) return `${from.id} is not a ${kind} sub-node`
  if (!ts || ts.slots?.[kind] === undefined) return `${to.id} takes no ${kind} sub-node`
  if (c.g.edges.some(e => e.kind === kind && e.from === from.id && e.to === to.id)) return 'Already attached'
  const max = ts.slots[kind]
  if (max != null && c.g.edges.filter(e => e.kind === kind && e.to === to.id).length >= max) return `${to.id} takes at most ${max} ${kind} sub-node${max === 1 ? '' : 's'}`
  c.g.edges.push({ id: eid(from.id, kind, to.id), from: from.id, fromPort: kind, to: to.id, kind })
  return null
}

function applyOne(c: Ctx, o: AssistantOp): OpResult | string {
  switch (o.op) {
    case 'updateNode': {
      const n = find(c, o.id)
      if (!n) return `No node ${String(o.id)}`
      const parts: string[] = []
      if (typeof o.label === 'string') {
        const l = o.label.trim().slice(0, 120)
        if (l) n.label = l
        else delete n.label
        parts.push('label')
      }
      if (o.config !== undefined) {
        if (!isObj(o.config)) return 'config must be an object'
        n.config = mergeConfig(n.config ?? {}, o.config)
        parts.push(...Object.keys(o.config).map(k => `config.${k}`))
      }
      if (o.settings !== undefined) {
        if (o.settings === null) delete n.settings
        else if (isObj(o.settings)) {
          const next = mergeConfig((n.settings ?? {}) as Record<string, unknown>, o.settings)
          if (Object.keys(next).length) n.settings = next as NodeSettings
          else delete n.settings
        } else return 'settings must be an object or null'
        parts.push('settings')
      }
      if (!parts.length) return 'Nothing to change'
      const dropped = pruneMain(c.g, n.id)
      return { op: 'updateNode', node: n.id, summary: `Updated ${n.id}: ${parts.join(', ')}${dropped ? ` (${dropped} connection${dropped === 1 ? '' : 's'} removed with an exit that no longer exists)` : ''}` }
    }
    case 'addNode': {
      const spec = typeof o.type === 'string' ? nodeSpec(o.type) : null
      if (!spec) return `Unknown node type ${String(o.type)}`
      if (spec.trigger && c.g.nodes.some(n => nodeSpec(n.type)?.trigger)) return 'The workflow already has a trigger'
      if (o.config !== undefined && !isObj(o.config)) return 'config must be an object'
      const defaults: Record<string, unknown> = {}
      for (const f of spec.fields) if (f.default !== undefined) defaults[f.key] = Array.isArray(f.default) ? [...f.default] : f.default
      const id = freeId(o.id, o.type, new Set(c.g.nodes.map(n => n.id)))
      let from: WorkflowNode | undefined
      let parent: WorkflowNode | undefined
      let port = ''
      let kind: SubNodeKind | undefined
      if (spec.subNode) {
        if (!o.attachTo) return `${o.type} is a sub-node: give attachTo { node, kind }`
        parent = find(c, o.attachTo.node)
        kind = o.attachTo.kind
        if (!parent) return `No node ${String(o.attachTo.node)} to attach to`
        if (kind !== spec.subNode) return `${o.type} attaches as "${spec.subNode}", not "${String(kind)}"`
        const pts = nodeSpec(parent.type)
        if (!pts || pts.slots?.[kind] === undefined) return `${parent.id} takes no ${kind} sub-node`
        const max = pts.slots[kind]
        if (max != null && c.g.edges.filter(e => e.kind === kind && e.to === parent!.id).length >= max) return `${parent.id} takes at most ${max} ${kind} sub-node${max === 1 ? '' : 's'}`
      } else if (o.after) {
        if (spec.trigger) return 'A trigger cannot follow another node'
        from = find(c, o.after.from)
        if (!from) return `No node ${String(o.after.from)} to follow`
        port = o.after.port
        if (!nodePorts(from).includes(port)) return `${from.id} has no exit "${port}" (exits: ${nodePorts(from).join(', ') || 'none'})`
      }
      const anchor = parent ?? from
      const at = parent ? { x: parent.position.x, y: parent.position.y + ROW + 40 } : anchor ? { x: anchor.position.x + COL, y: anchor.position.y } : { x: Math.max(0, ...c.g.nodes.map(n => n.position.x + COL)), y: 0 }
      const node: WorkflowNode = { id, type: o.type, ...(typeof o.label === 'string' && o.label.trim() ? { label: o.label.trim().slice(0, 120) } : {}), config: { ...defaults, ...(o.config ?? {}) }, position: place(c.g.nodes, at) }
      c.g.nodes.push(node)
      if (parent && kind) c.g.edges.push({ id: eid(id, kind, parent.id), from: id, fromPort: kind, to: parent.id, kind })
      else if (from) {
        // Inserted mid-flow: what the exit led to follows the new node.
        const next = c.g.edges.find(e => isMainEdge(e) && e.from === from!.id && e.fromPort === port)
        const first = nodePorts(node)[0]
        link(c, from, port, node, 'main')
        if (next && first) {
          const target = c.g.nodes.find(n => n.id === next.to)
          if (target) link(c, node, first, target, 'main')
        }
      }
      return { op: 'addNode', node: id, summary: `Added ${id} (${o.type})` }
    }
    case 'removeNode': {
      const n = find(c, o.id)
      if (!n) return `No node ${String(o.id)}`
      c.g.nodes = c.g.nodes.filter(x => x.id !== n.id)
      c.g.edges = c.g.edges.filter(e => e.from !== n.id && e.to !== n.id)
      c.g = pruneGroups(c.g)
      return { op: 'removeNode', node: n.id, summary: `Removed ${n.id}` }
    }
    case 'connect': {
      const from = find(c, o.from)
      const to = find(c, o.to)
      if (!from) return `No node ${String(o.from)}`
      if (!to) return `No node ${String(o.to)}`
      const kind: EdgeKind = typeof o.kind === 'string' && (EDGE_KINDS as readonly string[]).includes(o.kind) ? o.kind : 'main'
      const why = link(c, from, kind === 'main' ? String(o.port) : kind, to, kind)
      return why ?? { op: 'connect', node: from.id, summary: `Connected ${from.id}${kind === 'main' ? ` (${o.port})` : ''} to ${to.id}` }
    }
    case 'disconnect': {
      const before = c.g.edges.length
      c.g.edges = c.g.edges.filter(e => !(e.from === o.from && e.fromPort === o.port && e.to === o.to))
      return c.g.edges.length === before ? `No connection from ${String(o.from)} (${String(o.port)}) to ${String(o.to)}` : { op: 'disconnect', node: String(o.from), summary: `Disconnected ${o.from} (${o.port}) from ${o.to}` }
    }
    case 'addBuilder': {
      if (typeof o.builder !== 'string' || !isBuilder(o.builder)) return `Unknown builder ${String(o.builder)}`
      let from: WorkflowNode | undefined
      if (o.after) {
        from = find(c, o.after.from)
        if (!from) return `No node ${String(o.after.from)} to follow`
        if (!nodePorts(from).includes(o.after.port)) return `${from.id} has no exit "${o.after.port}" (exits: ${nodePorts(from).join(', ') || 'none'})`
      }
      const at = from ? { x: from.position.x + COL, y: from.position.y } : { x: Math.max(0, ...c.g.nodes.map(n => n.position.x + COL)), y: 0 }
      const b = instantiateBuilder(o.builder, c.g, place(c.g.nodes, at), { agents: c.agents })
      if (!b) return `Unknown builder ${o.builder}`
      c.g.nodes.push(...b.nodes)
      c.g.edges.push(...b.edges)
      c.g.groups = [...(c.g.groups ?? []), b.group]
      if (from && o.after) {
        const next = c.g.edges.find(e => isMainEdge(e) && e.from === from!.id && e.fromPort === o.after!.port)
        const main = b.nodes[0]
        link(c, from, o.after.port, main, 'main')
        const first = nodePorts(main)[0]
        const target = next && c.g.nodes.find(n => n.id === next.to)
        if (target && first) link(c, main, first, target, 'main')
      }
      return { op: 'addBuilder', node: b.nodes[0].id, summary: `Added ${b.group.id} (${o.builder}): ${b.nodes.map(n => n.id).join(', ')}` }
    }
    case 'group': {
      const ids = Array.isArray(o.nodes) ? o.nodes.filter((x): x is string => typeof x === 'string') : []
      const missing = ids.filter(id => !find(c, id))
      if (!ids.length) return 'group needs nodes'
      if (missing.length) return `No node ${missing.join(', ')}`
      const r = groupNodes(c.g, ids, typeof o.label === 'string' ? o.label : undefined, typeof o.description === 'string' ? o.description : undefined)
      if (!r.groupId) return 'Nothing to group'
      c.g = r.graph
      return { op: 'group', node: ids[0], summary: `Put ${ids.join(', ')} in builder ${r.groupId}` }
    }
    case 'ungroup': {
      if (!(c.g.groups ?? []).some(g => g.id === o.group)) return `No builder ${String(o.group)}`
      c.g = ungroup(c.g, o.group)
      return { op: 'ungroup', summary: `Ungrouped ${o.group}` }
    }
    default:
      return `Unknown op ${String((o as { op?: unknown }).op)}`
  }
}

/** Applies the ops in order to a copy of the graph; an op that cannot apply is rejected and the rest still run. */
export function applyOps(graph: WorkflowGraph, ops: unknown[], opts: { agents?: Record<string, string> } = {}): { graph: WorkflowGraph; applied: OpResult[]; rejected: RejectedOp[] } {
  const c: Ctx = { g: clone(graph), agents: opts.agents }
  const applied: OpResult[] = []
  const rejected: RejectedOp[] = []
  for (const o of ops) {
    if (!isObj(o) || typeof o.op !== 'string') {
      rejected.push({ op: o, reason: 'Not an operation' })
      continue
    }
    const r = applyOne(c, o as unknown as AssistantOp)
    if (typeof r === 'string') rejected.push({ op: o, reason: r })
    else applied.push(r)
  }
  return { graph: c.g, applied, rejected }
}

// ---- diff for the review screen ----

export interface FieldChange {
  field: string
  before: unknown
  after: unknown
}
export interface EdgeRef {
  from: string
  port: string
  to: string
  kind: EdgeKind
}
export interface AssistantDiff {
  addedNodes: { id: string; type: string; label: string }[]
  removedNodes: { id: string; type: string; label: string }[]
  updatedNodes: { id: string; label: string; fields: FieldChange[] }[]
  addedEdges: EdgeRef[]
  removedEdges: EdgeRef[]
}

const name = (n: WorkflowNode) => n.label?.trim() || nodeSpec(n.type)?.label || n.type
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (isObj(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x))
const ref = (e: WorkflowEdge): EdgeRef => ({ from: e.from, port: e.fromPort, to: e.to, kind: edgeKind(e) })
const ekey = (e: EdgeRef) => `${e.kind}\u0000${e.from}\u0000${e.port}\u0000${e.to}`

/** Nodes by id, edges by kind + from + port + to; positions are ignored. */
export function diffGraphs(before: WorkflowGraph, after: WorkflowGraph): AssistantDiff {
  const a = new Map(before.nodes.map(n => [n.id, n]))
  const b = new Map(after.nodes.map(n => [n.id, n]))
  const updatedNodes: AssistantDiff['updatedNodes'] = []
  for (const [id, y] of b) {
    const x = a.get(id)
    if (!x) continue
    const fields: FieldChange[] = []
    if ((x.label ?? '') !== (y.label ?? '')) fields.push({ field: 'label', before: x.label ?? null, after: y.label ?? null })
    const keys = [...new Set([...Object.keys(x.config ?? {}), ...Object.keys(y.config ?? {})])].sort()
    for (const k of keys) {
      const bv = has(x.config ?? {}, k) ? x.config[k] : null
      const av = has(y.config ?? {}, k) ? y.config[k] : null
      if (stable(bv) !== stable(av)) fields.push({ field: `config.${k}`, before: bv, after: av })
    }
    if (stable(x.settings ?? null) !== stable(y.settings ?? null)) fields.push({ field: 'settings', before: x.settings ?? null, after: y.settings ?? null })
    if (fields.length) updatedNodes.push({ id, label: name(y), fields })
  }
  const ae = new Map(before.edges.map(e => [ekey(ref(e)), ref(e)]))
  const be = new Map(after.edges.map(e => [ekey(ref(e)), ref(e)]))
  return {
    addedNodes: after.nodes.filter(n => !a.has(n.id)).map(n => ({ id: n.id, type: n.type, label: name(n) })),
    removedNodes: before.nodes.filter(n => !b.has(n.id)).map(n => ({ id: n.id, type: n.type, label: name(n) })),
    updatedNodes,
    addedEdges: [...be].filter(([k]) => !ae.has(k)).map(([, e]) => e),
    removedEdges: [...ae].filter(([k]) => !be.has(k)).map(([, e]) => e),
  }
}
