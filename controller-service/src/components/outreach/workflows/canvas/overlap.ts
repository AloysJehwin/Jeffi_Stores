import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { cardHeight, GRID, groupBox, isSubCard, snap } from '../graph-utils'
import { NODE_WIDTH, SUB_WIDTH } from './layout'

const GAP = GRID
const MAX_PASSES = 400

interface Rect {
  x: number
  y: number
  width: number
  height: number
}
const apart = (a: Rect, b: Rect) => a.x + a.width + GAP <= b.x || b.x + b.width + GAP <= a.x || a.y + a.height + GAP <= b.y || b.y + b.height + GAP <= a.y
const rectOf = (n: WorkflowNode, edges: readonly WorkflowEdge[]): Rect => ({ x: n.position.x, y: n.position.y, width: isSubCard(n, edges) ? SUB_WIDTH : NODE_WIDTH, height: cardHeight(n, edges) })
const below = (y: number) => Math.ceil(y / GRID) * GRID

/**
 * Pushes overlapping things down until they clear: nodes inside one builder, then each builder (moved whole) and each
 * loose node against the ones above it. Sub-nodes keep their place under a parent unless they land on something. Returns
 * the same graph when nothing overlaps, so a clean workflow is not marked as edited.
 */
export function resolveOverlaps(graph: WorkflowGraph): WorkflowGraph {
  const pos = new Map(graph.nodes.map(n => [n.id, { x: n.position.x, y: n.position.y }]))
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const rect = (id: string): Rect => ({ ...rectOf(byId.get(id)!, graph.edges), ...pos.get(id)! })
  const shift = (ids: string[], dy: number) => {
    for (const id of ids) pos.get(id)!.y += dy
  }
  const settle = (units: { ids: string[]; box: () => Rect | null }[]) => {
    const order = (list: typeof units) => [...list].sort((a, b) => (a.box()!.y - b.box()!.y) || (a.box()!.x - b.box()!.x))
    const placed: typeof units = []
    for (const u of order(units)) {
      for (let i = 0; i < MAX_PASSES; i++) {
        const mine = u.box()!
        const hit = placed.map(p => p.box()!).filter(r => !apart(mine, r)).sort((a, b) => b.y + b.height - (a.y + a.height))[0]
        if (!hit) break
        shift(u.ids, below(hit.y + hit.height + GAP) - mine.y)
      }
      placed.push(u)
    }
  }
  const grouped = new Set<string>()
  for (const g of graph.groups ?? []) {
    const members = g.nodes.filter(id => byId.has(id))
    members.forEach(id => grouped.add(id))
    settle(members.map(id => ({ ids: [id], box: () => rect(id) })))
  }
  const view = () => ({ nodes: graph.nodes.map(n => ({ ...n, position: pos.get(n.id)! })) })
  const boxOf = (ids: string[]) => () => {
    const nodes = view().nodes.filter(n => ids.includes(n.id))
    return nodes.length ? groupBox({ nodes, edges: graph.edges }, { id: '', nodes: ids }) : null
  }
  const units = [
    ...(graph.groups ?? []).map(g => g.nodes.filter(id => byId.has(id))).filter(ids => ids.length).map(ids => ({ ids, box: boxOf(ids) })),
    ...graph.nodes.filter(n => !grouped.has(n.id)).map(n => ({ ids: [n.id], box: () => rect(n.id) })),
  ]
  settle(units)
  const moved = graph.nodes.some(n => pos.get(n.id)!.y !== n.position.y)
  if (!moved) return graph
  return { ...graph, nodes: graph.nodes.map(n => (pos.get(n.id)!.y === n.position.y ? n : { ...n, position: { x: n.position.x, y: snap(pos.get(n.id)!.y) } })) }
}
