'use client'

import { useCallback, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Background, Controls, ReactFlow, ReactFlowProvider, type Edge, type Node } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { isMainEdge, OPEN_RUN_STATUSES, type WorkflowGraph, type WorkflowRunRow, type WorkflowStepRow } from '@controller/lib/outreach/workflows/types'
import BuilderGroupNode from '../workflows/canvas/BuilderGroup'
import { builderNode, collapseEdge, collapsedMembers } from '../workflows/canvas/builder-view'
import { useFlowViewport } from '../workflows/canvas/viewport'
import { resolveOverlaps } from '../workflows/canvas/overlap'
import { nodeRunsFrom } from '../workflows/canvas/RunOverlay'
import { nodeSummary, subEdgeProps, subKindOf } from '../workflows/graph-utils'
import { runHighlights } from '../workflows/run-highlights'
import WfNode, { type WfNodeData } from '../workflows/WfNode'

const nodeTypes = { wf: WfNode, builder: BuilderGroupNode }
const TAKEN = { stroke: '#22c55e', strokeWidth: 2.5 }
// i18n-keys: controller.workflows.runs.graph.*
const LEGEND: [string, string][] = [
  ['bg-green-500', 'done'],
  ['bg-amber-500', 'waiting'],
  ['bg-red-500', 'failed'],
  ['bg-border-secondary', 'notReached'],
]

/** The graph a run used, read-only: each node shows what the run did there, and the path it took is lit (flowing while the run is open).
 *  With a viewportKey, pan and zoom are kept under it (canvas/viewport.ts). */
export default function RunGraph({ graph, steps, run, className = 'h-[420px]', viewportKey }: {
  graph: WorkflowGraph
  steps: WorkflowStepRow[]
  run: Pick<WorkflowRunRow, 'status' | 'current_node_id'>
  className?: string
  viewportKey?: string
}) {
  const tr = useTranslations('controller.workflows.runs')
  const viewport = useFlowViewport(viewportKey)
  const open = OPEN_RUN_STATUSES.includes(run.status)
  // Builders are a view choice here too: collapse one to a card with its overall status.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const toggle = useCallback((id: string) => setCollapsed(cur => {
    const next = new Set(cur)
    if (!next.delete(id)) next.add(id)
    return next
  }), [])
  const view = useMemo(() => {
    const g = resolveOverlaps(graph)
    const h = runHighlights(g, steps, open ? run.current_node_id : null)
    const runs = nodeRunsFrom(steps)
    const hidden = collapsedMembers(g, collapsed)
    const boxes = (g.groups ?? []).flatMap(grp => builderNode(g, grp, { collapsed, readOnly: true, draggable: false, runs, onToggle: toggle }) ?? [])
    const nodes: Node[] = [...boxes, ...g.nodes.map(n => ({
      id: n.id,
      type: 'wf',
      position: n.position,
      draggable: false,
      hidden: hidden.has(n.id),
      data: { node: n, summary: nodeSummary(n), run: runs[n.id], live: h.current === n.id, dim: steps.length > 0 && !h.visited.has(n.id) && !subKindOf(n.type), wired: g.edges.flatMap(e => (e.from === n.id && isMainEdge(e) ? [e.fromPort] : [])) } satisfies WfNodeData,
    }))]
    const edges = g.edges.flatMap((e): Edge[] => {
      const ends = collapseEdge(e, hidden)
      if (!ends) return []
      if (!isMainEdge(e)) return [subEdgeProps(e)]
      const taken = h.taken.has(e.id)
      return [{ id: e.id, source: e.from, sourceHandle: e.fromPort, target: e.to, targetHandle: 'in', animated: taken && open, style: taken ? TAKEN : { opacity: 0.3 }, ...ends }]
    })
    return { nodes, edges }
  }, [graph, steps, open, run.current_node_id, collapsed, toggle])

  return (
    <div className="space-y-2">
      <div className={`${className} rounded-lg border border-border-default`} data-testid="run-graph">
        <ReactFlowProvider>
          <ReactFlow
            dir="ltr"
            nodes={view.nodes}
            edges={view.edges}
            nodeTypes={nodeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            fitView={viewport.fitView}
            fitViewOptions={{ padding: 0.15 }}
            defaultViewport={viewport.defaultViewport}
            onMoveEnd={viewport.onMoveEnd}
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
        {open && <li className="ms-auto" data-testid="run-graph-live">{tr('graph.live')}</li>}
      </ul>
    </div>
  )
}
