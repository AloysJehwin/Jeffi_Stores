import { edgeKind, type WorkflowEdge, type WorkflowGraph, type WorkflowNode } from './types'

export interface GraphDiff {
  addedNodes: WorkflowNode[]
  removedNodes: WorkflowNode[]
  changedNodes: { id: string; label: string; changes: string[] }[]
  addedEdges: WorkflowEdge[]
  removedEdges: WorkflowEdge[]
}

const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted((v as Record<string, unknown>)[k])]))
  return v
}
const nodeName = (n: WorkflowNode) => n.label?.trim() || n.type
const edgeKey = (e: WorkflowEdge) => `${edgeKind(e)}\u0000${e.from}\u0000${e.fromPort}\u0000${e.to}`

/** Nodes matched by id, edges by kind + from + port + to; positions are ignored. */
export function diffGraphs(a: WorkflowGraph, b: WorkflowGraph): GraphDiff {
  const an = new Map(a.nodes.map(n => [n.id, n]))
  const bn = new Map(b.nodes.map(n => [n.id, n]))
  const changedNodes: GraphDiff['changedNodes'] = []
  for (const [id, y] of bn) {
    const x = an.get(id)
    if (!x) continue
    const changes: string[] = []
    if (x.type !== y.type) changes.push('type')
    if ((x.label ?? '') !== (y.label ?? '')) changes.push('label')
    const keys = [...new Set([...Object.keys(x.config ?? {}), ...Object.keys(y.config ?? {})])].sort()
    for (const k of keys) if (!same(x.config?.[k], y.config?.[k])) changes.push(`config.${k}`)
    if (!same(x.settings, y.settings)) changes.push('settings')
    if (!!x.disabled !== !!y.disabled) changes.push('disabled')
    if (!same(x.pinned, y.pinned)) changes.push('pinned')
    if (changes.length) changedNodes.push({ id, label: nodeName(y), changes })
  }
  const ae = new Set(a.edges.map(edgeKey))
  const be = new Set(b.edges.map(edgeKey))
  return {
    addedNodes: b.nodes.filter(n => !an.has(n.id)),
    removedNodes: a.nodes.filter(n => !bn.has(n.id)),
    changedNodes,
    addedEdges: b.edges.filter(e => !ae.has(edgeKey(e))),
    removedEdges: a.edges.filter(e => !be.has(edgeKey(e))),
  }
}

export function summarizeDiff(d: GraphDiff): string {
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  const parts = [
    d.addedNodes.length && `${d.addedNodes.length} added`,
    d.removedNodes.length && `${d.removedNodes.length} removed`,
    d.changedNodes.length && `${d.changedNodes.length} changed`,
    d.addedEdges.length && `${plural(d.addedEdges.length, 'connection')} added`,
    d.removedEdges.length && `${plural(d.removedEdges.length, 'connection')} removed`,
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : 'No changes'
}
