import type { Node } from '@xyflow/react'
import { isMainEdge, type NodeGroup, type WorkflowEdge, type WorkflowGraph } from '@controller/lib/outreach/workflows/types'
import { GROUP_PREFIX, groupBox, isSubCard } from '../graph-utils'
import type { BuilderGroupData } from './BuilderGroup'
import { NODE_WIDTH } from './layout'
import type { NodeRun } from './RunOverlay'

/** The box of a collapsed builder: one card where the group's box starts. */
export const COLLAPSED_SIZE = { width: NODE_WIDTH, height: 72 }
export const BUILDER_HANDLE = 'wf-builder-handle'

export type BuilderStatus = 'failed' | 'waiting' | 'running' | 'done' | 'partial' | 'idle'

/**
 * How a run went across a builder's steps (sub-nodes never run, so only main nodes count). Null when there is no run to judge by.
 */
export function builderStatus(graph: Pick<WorkflowGraph, 'nodes'> & { edges?: readonly WorkflowEdge[] }, group: NodeGroup, runs: Record<string, NodeRun> | null | undefined): BuilderStatus | null {
  if (!runs) return null
  const main = graph.nodes.filter(n => group.nodes.includes(n.id) && !isSubCard(n, graph.edges ?? [])).map(n => runs[n.id])
  const seen = main.filter((r): r is NodeRun => !!r)
  if (!seen.length) return 'idle'
  if (seen.some(r => r.status === 'error')) return 'failed'
  if (seen.some(r => r.status === 'waiting' || r.status === 'blocked')) return 'waiting'
  if (seen.some(r => r.ms === null)) return 'running'
  return seen.length === main.length ? 'done' : 'partial'
}

/** Member node id -> its builder id, for the builders that are collapsed. */
export function collapsedMembers(graph: Pick<WorkflowGraph, 'groups'>, collapsed: ReadonlySet<string>): Map<string, string> {
  const out = new Map<string, string>()
  for (const g of graph.groups ?? []) if (collapsed.has(g.id)) for (const id of g.nodes) out.set(id, g.id)
  return out
}

export interface EdgeEnds {
  source?: string
  target?: string
  sourceHandle?: string
  targetHandle?: string
}

/**
 * Where an edge is drawn while builders are collapsed: `{}` leaves it, null hides it (inside one box, or a sub-node link
 * leaving it), else the ends move to the box's own handles ("out" on the right, "in" on the left).
 */
export function collapseEdge(e: WorkflowEdge, hidden: ReadonlyMap<string, string>): EdgeEnds | null {
  const from = hidden.get(e.from)
  const to = hidden.get(e.to)
  if (!from && !to) return {}
  if (from && from === to) return null
  if (!isMainEdge(e)) return null
  return {
    ...(from ? { source: `${GROUP_PREFIX}${from}`, sourceHandle: 'out' } : {}),
    ...(to ? { target: `${GROUP_PREFIX}${to}`, targetHandle: 'in' } : {}),
  }
}

export interface BuilderNodeOpts {
  collapsed: ReadonlySet<string>
  readOnly: boolean
  draggable?: boolean
  runs?: Record<string, NodeRun> | null
  /** Validation errors among the builder's nodes, by builder id. */
  errors?: Record<string, number>
  onRename?: BuilderGroupData['onRename']
  onUngroup?: BuilderGroupData['onUngroup']
  onToggle?: BuilderGroupData['onToggle']
  onDelete?: BuilderGroupData['onDelete']
}

/** A builder as a canvas node: its box around the members (only the header takes the pointer), or one card when collapsed. Null when it has no nodes. */
export function builderNode(graph: WorkflowGraph, g: NodeGroup, o: BuilderNodeOpts): Node | null {
  const b = groupBox(graph, g)
  if (!b) return null
  const collapsed = o.collapsed.has(g.id)
  const data: BuilderGroupData = {
    group: g, readOnly: o.readOnly, collapsed, status: builderStatus(graph, g, o.runs), errors: o.errors?.[g.id] ?? 0,
    onRename: o.onRename, onUngroup: o.onUngroup, onToggle: o.onToggle, onDelete: o.onDelete,
  }
  return {
    id: `${GROUP_PREFIX}${g.id}`,
    type: 'builder',
    position: { x: b.x, y: b.y },
    zIndex: collapsed ? 0 : -2,
    draggable: o.draggable ?? !o.readOnly,
    dragHandle: collapsed ? undefined : `.${BUILDER_HANDLE}`,
    style: collapsed ? { width: COLLAPSED_SIZE.width, height: COLLAPSED_SIZE.height } : { width: b.width, height: b.height, pointerEvents: 'none' as const },
    data,
  }
}
