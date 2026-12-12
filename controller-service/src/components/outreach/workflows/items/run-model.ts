// Pure helpers that read an editor run (RunData) against the graph: what reached a node, what it put out, what the canvas shows.

import { nodePorts, nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { isMainEdge, type WorkflowEdge, type WorkflowGraph, type WorkflowNode } from '@controller/lib/outreach/workflows/types'
import type { Item, NodeRun, RunData } from '@controller/lib/outreach/workflows/items/types'

export const isItemsGraph = (g: Pick<WorkflowGraph, 'engine'> | null | undefined): boolean => g?.engine === 'items'

/** The input slots of a node with several (Merge); null for one-input nodes, which use the handle 'in'. */
export function multiInputs(node: Pick<WorkflowNode, 'type' | 'config'>): string[] | null {
  const ins = nodeSpec(node.type)?.inputs
  const list = typeof ins === 'function' ? ins(node.config ?? {}) : ins
  return list && list.length > 1 ? [...list] : null
}

/** The slot a stored toPort lands on (the first when absent or unknown). */
export const slotOf = (ins: string[], toPort?: string): string => (toPort && ins.includes(toPort) ? toPort : ins[0])

export const lastRun = (rd: RunData | null | undefined, id: string): NodeRun | undefined => {
  const runs = rd?.[id]
  return runs?.length ? runs[runs.length - 1] : undefined
}

export const outputSlot = (node: WorkflowNode | undefined, port: string): number => (node ? Math.max(0, nodePorts(node).indexOf(port)) : 0)

export interface Parent {
  edge: WorkflowEdge
  node: WorkflowNode
  /** The output slot of the parent this edge leaves from. */
  slot: number
}

/** The nodes wired into `nodeId` by main edges, in edge order. */
export function parentsOf(graph: WorkflowGraph, nodeId: string): Parent[] {
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  return graph.edges.flatMap((edge): Parent[] => {
    if (!isMainEdge(edge) || edge.to !== nodeId) return []
    const node = byId.get(edge.from)
    return node ? [{ edge, node, slot: outputSlot(node, edge.fromPort) }] : []
  })
}

export interface InputView {
  parents: Parent[]
  parent: Parent | null
  runCount: number
  run: number
  items: Item[]
  hasData: boolean
}

/** What reached the node: the picked parent's picked run (default: the one that fed the node's last run, else the latest). */
export function inputView(graph: WorkflowGraph, runData: RunData | null | undefined, nodeId: string, pick: { parent?: string | null; run?: number | null } = {}): InputView {
  const parents = parentsOf(graph, nodeId)
  const own = lastRun(runData, nodeId)
  const fed = own?.source?.find(s => s && parents.some(p => p.node.id === s.node)) ?? null
  const ran = (p: Parent) => (runData?.[p.node.id]?.length ?? 0) > 0
  const parent = parents.find(p => p.edge.id === pick.parent) ?? parents.find(p => p.node.id === fed?.node) ?? parents.find(ran) ?? parents[0] ?? null
  const runs = parent ? runData?.[parent.node.id] ?? [] : []
  const run = pick.run != null && pick.run >= 0 && pick.run < runs.length ? pick.run : fed && parent && fed.node === parent.node.id && fed.run < runs.length ? fed.run : Math.max(0, runs.length - 1)
  if (parent && runs.length) {
    const items = runs[run]?.output?.[parent.slot] ?? []
    return { parents, parent, runCount: runs.length, run, items, hasData: true }
  }
  const kept = own?.input?.[0]
  return { parents, parent, runCount: 0, run: 0, items: kept ?? [], hasData: !!kept }
}

export interface OutputView {
  runs: NodeRun[]
  run: number
  data: NodeRun | undefined
}

export function outputView(runData: RunData | null | undefined, nodeId: string, pickRun?: number | null): OutputView {
  const runs = runData?.[nodeId] ?? []
  const run = pickRun != null && pickRun >= 0 && pickRun < runs.length ? pickRun : Math.max(0, runs.length - 1)
  return { runs, run, data: runs[run] }
}

/** What a node ran with on the canvas: its last run's state, how many runs and how many items it put out. */
export interface NodeBadge {
  status: NodeRun['status']
  runs: number
  items: number
  ms: number
  error?: string
}

export function nodeBadges(runData: RunData | null | undefined): Record<string, NodeBadge> {
  const out: Record<string, NodeBadge> = {}
  for (const [id, runs] of Object.entries(runData ?? {})) {
    const last = runs[runs.length - 1]
    if (!last) continue
    out[id] = { status: last.status, runs: runs.length, items: last.output.reduce((s, o) => s + o.length, 0), ms: last.executionTime, error: last.error?.message }
  }
  return out
}

/** Items that went along each main edge in the latest run of its source node. */
export function edgeCounts(graph: WorkflowGraph, runData: RunData | null | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  if (!runData) return out
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  for (const e of graph.edges) {
    if (!isMainEdge(e)) continue
    const run = lastRun(runData, e.from)
    if (!run) continue
    out[e.id] = run.output[outputSlot(byId.get(e.from), e.fromPort)]?.length ?? 0
  }
  return out
}

export const itemsEdgeId = (from: string, port: string, to: string, toPort?: string) => `e_${from}_${port}_${to}${toPort ? `_${toPort}` : ''}`

/** Adds a wire (several may leave one output and several may enter one input, as in n8n); an identical wire is kept once. */
export function connectItems(edges: WorkflowEdge[], from: string, fromPort: string, to: string, toPort?: string): WorkflowEdge[] {
  if (from === to) return edges
  const id = itemsEdgeId(from, fromPort, to, toPort)
  if (edges.some(e => e.id === id)) return edges
  return [...edges, { id, from, fromPort, to, ...(toPort ? { toPort } : {}) }]
}

/** The ports a node puts items on, with 'error' last (nodePorts already adds it for onError errorOutput). */
export const outputPorts = (node: WorkflowNode): string[] => nodePorts(node)

/** The items of a node's pinned output, as the editor shows them. */
export const pinnedItems = (graph: WorkflowGraph, nodeId: string): Item[] | null => {
  const p = graph.pinData?.[nodeId]
  return p ? p.map(x => ({ json: x.json })) : null
}
