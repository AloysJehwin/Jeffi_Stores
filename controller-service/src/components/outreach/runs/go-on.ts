import { stepKind } from '@controller/lib/outreach/kpis/profile'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { isMainEdge, type WorkflowGraph, type WorkflowNode, type WorkflowRunRow, type WorkflowStepRow } from '@controller/lib/outreach/workflows/types'

/** The code the re-run route answers when a re-run from the start would call them again: only then is going on offered. */
export const ALREADY_CALLED = 'already_called'

/**
 * Where a run that already called them goes on: the step after the last one it finished, so nothing it did is done again.
 * Null once it completed, or when no step follows (its exit leads nowhere, or it took several at once).
 */
export function goOnStep(run: Pick<WorkflowRunRow, 'status'>, steps: Pick<WorkflowStepRow, 'node_id' | 'status' | 'port'>[], graph: Pick<WorkflowGraph, 'nodes' | 'edges'> | null): WorkflowNode | null {
  if (!graph || run.status === 'completed') return null
  const done = [...steps].reverse().find(s => s.status === 'ok' || s.status === 'skipped')
  if (!done?.port) return null
  const edge = graph.edges.find(e => isMainEdge(e) && e.from === done.node_id && e.fromPort === done.port)
  return (edge && graph.nodes.find(n => n.id === edge.to)) || null
}

/** A step that can call or message the person (Showcase sends their links): going on from it asks first. */
export const reachesThem = (type: string): boolean => ['call', 'whatsapp', 'sms', 'email', 'showcase'].includes(stepKind(type)) || !!nodeSpec(type)?.channel
