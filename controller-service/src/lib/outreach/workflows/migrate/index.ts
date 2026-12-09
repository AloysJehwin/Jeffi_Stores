import type { EdgeKind, WorkflowEdge, WorkflowGraph, WorkflowNode } from '../types'
import { UPGRADES_AI_VOICE } from './ai-voice'
import { UPGRADES_APPS } from './apps'
import { UPGRADES_CORE } from './core'
import { UPGRADES_MESSAGING } from './messaging'

// Old node types → the n8n-style service nodes (docs/plans/WORKFLOW_N8N_NODES.md). A draft is upgraded when the editor loads it
// and when it is published; a saved version (and a parked run on it) keeps its old types, whose executors stay as aliases.
// Pure and browser-safe.

/** Where an old exit's connections now leave from: a port of the upgraded node, or of a node the upgrade added. */
export type PortTarget = string | { node: string; port: string }

export interface Upgraded {
  type: string
  config: Record<string, unknown>
  label?: string
  /** Old exit → new exit. An old exit left out keeps its name. */
  ports?: Record<string, PortTarget>
  /** Nodes and edges the upgrade adds: a Switch after a node whose several exits became one, a chat model under a new agent. */
  add?: { nodes: WorkflowNode[]; edges: WorkflowEdge[] }
  /** Old sub-node edges into this node: kind → the node (this one or an added one) and kind they now attach to. */
  subs?: Partial<Record<Exclude<EdgeKind, 'main'>, { node: string; kind: Exclude<EdgeKind, 'main'> }>>
}

export interface UpgradeContext {
  graph: WorkflowGraph
  /** A node id not used in the graph yet (nor by earlier calls), built from `base`. */
  newId: (base: string) => string
}

/** Null: leave the node as it is (an alias that needs no change, or a config it cannot read). */
export type Upgrade = (node: WorkflowNode, ctx: UpgradeContext) => Upgraded | null

/** One entry per retired type, filled per node family (migrate/<family>.ts). */
export const UPGRADES: Readonly<Record<string, Upgrade>> = { ...UPGRADES_MESSAGING, ...UPGRADES_AI_VOICE, ...UPGRADES_APPS, ...UPGRADES_CORE }

export interface UpgradeResult {
  graph: WorkflowGraph
  /** Ids of the nodes that changed type. */
  changed: string[]
}

/** A Switch on `value` with one exit per case (and `default`), placed right of `after`; used when several old exits become one. */
export function switchNode(id: string, after: WorkflowNode, value: string, cases: string[], label?: string): WorkflowNode {
  return { id, type: 'logic.switch', ...(label ? { label } : {}), config: { value, cases }, position: { x: after.position.x + 220, y: after.position.y } }
}

/** A sub-node placed under its parent. */
export function subNodeAt(id: string, type: string, parent: WorkflowNode, config: Record<string, unknown>, slot = 0, label?: string): WorkflowNode {
  return { id, type, ...(label ? { label } : {}), config, position: { x: parent.position.x - 80 + slot * 140, y: parent.position.y + 160 } }
}

export const edge = (from: string, fromPort: string, to: string, kind?: EdgeKind): WorkflowEdge => ({
  id: `e_${from}_${fromPort}_${to}`,
  from,
  fromPort,
  to,
  ...(kind && kind !== 'main' ? { kind } : {}),
})

/** Upgrades every node with a registered upgrade; nodes, edges and groups keep their ids. Running it twice changes nothing more. */
export function upgradeGraph(graph: WorkflowGraph, upgrades: Readonly<Record<string, Upgrade>> = UPGRADES): UpgradeResult {
  const taken = new Set(graph.nodes.map(n => n.id))
  const newId = (base: string) => {
    const clean = base.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'n'
    let id = clean
    for (let i = 2; taken.has(id); i++) id = `${clean}_${i}`
    taken.add(id)
    return id
  }
  const ctx: UpgradeContext = { graph, newId }
  const nodes: WorkflowNode[] = []
  const added: WorkflowNode[] = []
  let edges: WorkflowEdge[] = [...graph.edges]
  const extraEdges: WorkflowEdge[] = []
  const changed: string[] = []
  for (const n of graph.nodes) {
    const up = Object.prototype.hasOwnProperty.call(upgrades, n.type) ? upgrades[n.type] : undefined
    const u = up?.(n, ctx)
    if (!u || (u.type === n.type && u.config === n.config && !u.ports && !u.add && !u.subs)) {
      nodes.push(n)
      continue
    }
    changed.push(n.id)
    nodes.push({ ...n, type: u.type, config: u.config, ...(u.label !== undefined ? { label: u.label } : {}) })
    if (u.add) {
      added.push(...u.add.nodes)
      extraEdges.push(...u.add.edges)
    }
    edges = edges.map(e => {
      if (e.from === n.id && (e.kind ?? 'main') === 'main' && u.ports && Object.prototype.hasOwnProperty.call(u.ports, e.fromPort)) {
        const t = u.ports[e.fromPort]
        return typeof t === 'string' ? { ...e, fromPort: t } : { ...e, from: t.node, fromPort: t.port, id: `${e.id}~${t.node}` }
      }
      if (e.to === n.id && e.kind && e.kind !== 'main' && u.subs?.[e.kind]) {
        const s = u.subs[e.kind]!
        return { ...e, to: s.node, kind: s.kind, fromPort: s.kind }
      }
      return e
    })
  }
  if (!changed.length) return { graph, changed }
  // Nodes an upgrade adds join the box (group) of the node they came from. Two old exits mapped onto one leave it twice: validation shows it.
  const groups = graph.groups?.map(g => {
    const extra = added.filter(a => extraEdges.some(e => (e.from === a.id && g.nodes.includes(e.to)) || (e.to === a.id && g.nodes.includes(e.from)))).map(a => a.id)
    return extra.length ? { ...g, nodes: [...g.nodes, ...extra] } : g
  })
  return { graph: { ...graph, nodes: [...nodes, ...added], edges: [...edges, ...extraEdges], ...(groups ? { groups } : {}) }, changed }
}
