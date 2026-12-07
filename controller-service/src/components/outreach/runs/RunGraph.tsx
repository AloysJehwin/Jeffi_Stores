'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { Background, Controls, ReactFlow, ReactFlowProvider, type Edge, type Node } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { isMainEdge, OPEN_RUN_STATUSES, type WorkflowGraph, type WorkflowRunRow, type WorkflowStepRow } from '@controller/lib/outreach/workflows/types'
import { nodeRunsFrom } from '../workflows/canvas/RunOverlay'
import { nodeSummary, subEdgeProps, subKindOf } from '../workflows/graph-utils'
import { runHighlights } from '../workflows/run-highlights'
import WfNode, { type WfNodeData } from '../workflows/WfNode'

const nodeTypes = { wf: WfNode }
const TAKEN = { stroke: '#22c55e', strokeWidth: 2.5 }
// i18n-keys: controller.workflows.runs.graph.*
const LEGEND: [string, string][] = [
  ['bg-green-500', 'done'],
  ['bg-amber-500', 'waiting'],
  ['bg-red-500', 'failed'],
  ['bg-slate-300 dark:bg-slate-600', 'notReached'],
]

/** The graph a run used, read-only: each node shows what the run did there, and the path it took is lit (flowing while the run is open). */
export default function RunGraph({ graph, steps, run, className = 'h-[420px]' }: {
  graph: WorkflowGraph
  steps: WorkflowStepRow[]
  run: Pick<WorkflowRunRow, 'status' | 'current_node_id'>
  className?: string
}) {
  const tr = useTranslations('controller.workflows.runs')
  const open = OPEN_RUN_STATUSES.includes(run.status)
  const view = useMemo(() => {
    const h = runHighlights(graph, steps, open ? run.current_node_id : null)
    const runs = nodeRunsFrom(steps)
    const nodes: Node[] = graph.nodes.map(n => ({
      id: n.id,
      type: 'wf',
      position: n.position,
      draggable: false,
      data: { node: n, summary: nodeSummary(n), run: runs[n.id], live: h.current === n.id, dim: steps.length > 0 && !h.visited.has(n.id) && !subKindOf(n.type) } satisfies WfNodeData,
    }))
    const edges: Edge[] = graph.edges.map(e => {
      if (!isMainEdge(e)) return subEdgeProps(e)
      const taken = h.taken.has(e.id)
      return { id: e.id, source: e.from, sourceHandle: e.fromPort, target: e.to, targetHandle: 'in', animated: taken && open, style: taken ? TAKEN : { opacity: 0.3 } }
    })
    return { nodes, edges }
  }, [graph, steps, open, run.current_node_id])

  return (
    <div className="space-y-2">
      <div className={`${className} rounded-lg border border-border-default`} data-testid="run-graph">
        <ReactFlowProvider>
          <ReactFlow
            nodes={view.nodes}
            edges={view.edges}
            nodeTypes={nodeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            fitView
            fitViewOptions={{ padding: 0.15 }}
            minZoom={0.2}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={16} />
            <Controls showInteractive={false} position="bottom-left" />
          </ReactFlow>
        </ReactFlowProvider>
      </div>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-foreground-muted" aria-label={tr('graph.legend')}>
        {LEGEND.map(([dot, key]) => (
          <li key={key} className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
            {tr(`graph.${key}`)}
          </li>
        ))}
        {open && <li className="ml-auto" data-testid="run-graph-live">{tr('graph.live')}</li>}
      </ul>
    </div>
  )
}
