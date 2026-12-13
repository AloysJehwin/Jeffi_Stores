import { hooksOf } from './library/hooks'
import { fieldVisible, nodeSpec } from './node-manifest'
import { isMainEdge, type WorkflowEdge, type WorkflowGraph, type WorkflowNode } from './types'

// Small readers over a graph, shared by the store, the runs and the engine. Import-free.

export const nodeById = (graph: WorkflowGraph): Map<string, WorkflowNode> => new Map(graph.nodes.map(n => [n.id, n]))

export const triggerNode = (graph: WorkflowGraph): WorkflowNode | null => graph.nodes.find(n => nodeSpec(n.type)?.trigger) ?? null

/** The triggers of one type that start runs: every enabled one in an items graph (it may hold several), else the first trigger. */
export const triggersOfType = (graph: WorkflowGraph, type: string): WorkflowNode[] => {
  if (graph.engine === 'items') return graph.nodes.filter(n => n.type === type && !n.disabled)
  const t = triggerNode(graph)
  return t && t.type === type ? [t] : []
}

/** The edge leaving `nodeId` by `port`, if connected. */
export const edgeFrom = (graph: WorkflowGraph, nodeId: string, port: string): WorkflowEdge | null => graph.edges.find(e => isMainEdge(e) && e.from === nodeId && e.fromPort === port) ?? null

/** Every tool the graph's nodes can run: what `invokeTool` is allowed to execute for its runs. */
export function graphTools(graph: WorkflowGraph): string[] {
  const out = new Set<string>()
  for (const n of graph.nodes) {
    const h = hooksOf(n.type)
    if (h.tool) for (const name of Array.isArray(h.tool) ? h.tool : [h.tool]) out.add(name)
    const named = h.toolField ? n.config?.[h.toolField] : null
    if (typeof named === 'string' && named) out.add(named)
  }
  return [...out]
}

/** The agents a node lists (agent.router, agent.team): slugs, or ids when an agent has none. */
export function graphListedAgents(graph: WorkflowGraph): string[] {
  const out = new Set<string>()
  for (const n of graph.nodes) {
    for (const k of hooksOf(n.type).agentFields ?? []) {
      const v = n.config?.[k]
      if (Array.isArray(v)) for (const a of v) if (typeof a === 'string' && a.trim()) out.add(a.trim())
    }
  }
  return [...out]
}

/**
 * Every agent the graph runs: the single-agent nodes by id, plus the lists of the router and team nodes. Activation
 * checks all of them.
 */
export function graphAgentIds(graph: WorkflowGraph): string[] {
  const out = new Set<string>()
  for (const n of graph.nodes) {
    for (const k of hooksOf(n.type).agentFields ?? []) {
      const v = n.config?.[k]
      const isList = nodeSpec(n.type)?.fields.find(f => f.key === k)?.kind === 'agents'
      if (!isList && typeof v === 'string' && v.trim()) out.add(v.trim())
    }
  }
  for (const a of graphListedAgents(graph)) out.add(a)
  return [...out]
}

/** Fills the manifest's defaults into the fields a node left empty. */
export function withDefaults(type: string, config: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(config ?? {}) }
  const spec = nodeSpec(type)
  // Resource and operation first: which of the other fields show (and so take their default) depends on them.
  for (const f of spec?.fields ?? []) if ((f.key === 'resource' || f.key === 'operation') && (out[f.key] === undefined || out[f.key] === null || out[f.key] === '') && f.default !== undefined && fieldVisible(f, out, spec!.fields)) out[f.key] = f.default
  // A field with displayOptions takes its default only when it shows (n8n repeats a key per resource); the older showIf fields always do.
  const done = new Set<string>()
  for (const f of spec?.fields ?? []) {
    if (done.has(f.key) || (f.displayOptions && !fieldVisible(f, out, spec!.fields))) continue
    done.add(f.key)
    const v = out[f.key]
    const empty = v === undefined || v === null || v === ''
    if (empty && f.default !== undefined) out[f.key] = f.default
  }
  return out
}
