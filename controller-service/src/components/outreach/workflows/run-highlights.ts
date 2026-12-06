import { isMainEdge, type WorkflowGraph, type WorkflowStepRow } from '@controller/lib/outreach/workflows/types'

/** Which nodes and edges a run touched, from its step log. */
export function runHighlights(graph: WorkflowGraph, steps: Pick<WorkflowStepRow, 'node_id' | 'port' | 'status'>[], current: string | null) {
  const visited = new Set(steps.map(s => s.node_id))
  const failed = new Set(steps.filter(s => s.status === 'error').map(s => s.node_id))
  const taken = new Set(graph.edges.filter(e => isMainEdge(e) && steps.some(s => s.node_id === e.from && s.port === e.fromPort) && visited.has(e.to)).map(e => e.id))
  return { visited, failed, taken, current }
}
