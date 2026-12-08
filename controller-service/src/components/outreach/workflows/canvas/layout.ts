export const NODE_WIDTH = 224
export const COL_GAP = 96
export const ROW_GAP = 40
/** Most exit rows a card draws; with more exits the last row is "+N more". */
export const PORT_ROWS = 6
/** Card height: header plus a row per exit. */
export const nodeHeight = (ports: number) => 64 + Math.min(Math.max(0, ports), PORT_ROWS) * 20

/** The exits such a card shows (wired ones first, in port order) and the ones that share the last row. */
export function foldPorts(ports: string[], wired: readonly string[] = []): { shown: string[]; folded: string[] } {
  if (ports.length <= PORT_ROWS) return { shown: ports, folded: [] }
  const used = new Set(wired)
  const pick = new Set([...ports.filter(p => used.has(p)), ...ports.filter(p => !used.has(p))].slice(0, PORT_ROWS - 1))
  return { shown: ports.filter(p => pick.has(p)), folded: ports.filter(p => !pick.has(p)) }
}

export interface LayoutNode {
  id: string
  height?: number
}
export interface LayoutEdge {
  from: string
  to: string
}

/**
 * Tidy-up: layers left to right by the longest path from the roots (a loop's back edge is ignored), nodes in a layer
 * ordered by the average row of what feeds them and placed near it without overlapping. Returns the new top-left of
 * every node, the top-left-most at `origin`; positions are not snapped here.
 */
export function tidyLayout(nodes: LayoutNode[], edges: LayoutEdge[], origin = { x: 0, y: 0 }): Record<string, { x: number; y: number }> {
  const ids = new Set(nodes.map(n => n.id))
  const es = edges.filter(e => ids.has(e.from) && ids.has(e.to) && e.from !== e.to)
  const out = new Map<string, string[]>()
  for (const n of nodes) out.set(n.id, [])
  for (const e of es) out.get(e.from)!.push(e.to)

  // Break cycles: an edge back to a node still on the DFS stack is dropped.
  const state = new Map<string, 1 | 2>()
  const back = new Set<string>()
  const visit = (id: string) => {
    state.set(id, 1)
    for (const to of out.get(id)!) {
      const s = state.get(to)
      if (s === 1) back.add(`${id}>${to}`)
      else if (!s) visit(to)
    }
    state.set(id, 2)
  }
  const hasIn = new Set(es.map(e => e.to))
  for (const n of nodes) if (!hasIn.has(n.id) && !state.has(n.id)) visit(n.id)
  for (const n of nodes) if (!state.has(n.id)) visit(n.id)
  const dag = es.filter(e => !back.has(`${e.from}>${e.to}`))

  const layer = new Map<string, number>(nodes.map(n => [n.id, 0]))
  const indeg = new Map<string, number>(nodes.map(n => [n.id, 0]))
  for (const e of dag) indeg.set(e.to, indeg.get(e.to)! + 1)
  const queue = nodes.filter(n => indeg.get(n.id) === 0).map(n => n.id)
  while (queue.length) {
    const id = queue.shift()!
    for (const e of dag) {
      if (e.from !== id) continue
      layer.set(e.to, Math.max(layer.get(e.to)!, layer.get(id)! + 1))
      indeg.set(e.to, indeg.get(e.to)! - 1)
      if (indeg.get(e.to) === 0) queue.push(e.to)
    }
  }

  const depth = Math.max(0, ...layer.values())
  const columns: string[][] = Array.from({ length: depth + 1 }, () => [])
  for (const n of nodes) columns[layer.get(n.id)!].push(n.id)
  const height = new Map(nodes.map(n => [n.id, n.height ?? nodeHeight(1)]))
  const centre = new Map<string, number>()
  const place: Record<string, { x: number; y: number }> = {}

  columns.forEach((col, c) => {
    const want = new Map<string, number | null>()
    for (const id of col) {
      const ys = dag.filter(e => e.to === id).map(e => centre.get(e.from)).filter((y): y is number => y !== undefined)
      want.set(id, ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : null)
    }
    // Sorting is stable, so unconnected ones keep their input order.
    const ordered = [...col].sort((a, b) => (want.get(a) ?? 0) - (want.get(b) ?? 0))
    let floor: number | null = null
    for (const id of ordered) {
      const h = height.get(id)!
      const w = want.get(id)
      const desired = w == null ? (floor ?? 0) : w - h / 2
      const top: number = floor == null ? desired : Math.max(desired, floor)
      centre.set(id, top + h / 2)
      place[id] = { x: c * (NODE_WIDTH + COL_GAP), y: top }
      floor = top + h + ROW_GAP
    }
  })

  const minY = Math.min(0, ...Object.values(place).map(p => p.y))
  const res: Record<string, { x: number; y: number }> = {}
  for (const [id, p] of Object.entries(place)) res[id] = { x: origin.x + p.x, y: origin.y + p.y - minY }
  return res
}

export const SUB_WIDTH = 168
export const SUB_CARD_HEIGHT = 56
const SUB_GAP = 16
const SUB_DROP = 48

/** parent id -> its sub-nodes, in edge order. */
const childrenOf = (subEdges: { from: string; to: string }[]) => {
  const m = new Map<string, string[]>()
  for (const e of subEdges) m.set(e.to, [...(m.get(e.to) ?? []), e.from])
  return m
}

/** Extra height under a node for the rows of sub-nodes hanging from it (a call's agent, that agent's tools). */
export function subExtra(id: string, subEdges: { from: string; to: string }[], depth = 0): number {
  const kids = childrenOf(subEdges).get(id) ?? []
  if (!kids.length || depth > 4) return 0
  return SUB_DROP + SUB_CARD_HEIGHT + Math.max(...kids.map(k => subExtra(k, subEdges, depth + 1)))
}

/**
 * Puts each parent's sub-nodes in a row under it, centred on it: an agent below its call, tools below their agent.
 * `place` holds the laid out main nodes (top-left) and `heights` their card heights; returns the sub-nodes' positions.
 */
export function placeSubNodes(place: Record<string, { x: number; y: number }>, heights: Record<string, number>, subEdges: { from: string; to: string }[]): Record<string, { x: number; y: number }> {
  const kids = childrenOf(subEdges)
  const out: Record<string, { x: number; y: number }> = {}
  const width = (id: string, depth = 0): number => {
    const k = kids.get(id) ?? []
    return k.length && depth < 4 ? Math.max(SUB_WIDTH, k.reduce((t, c) => t + width(c, depth + 1), 0) + SUB_GAP * (k.length - 1)) : SUB_WIDTH
  }
  const row = (parent: string, centreX: number, top: number, depth: number) => {
    const k = kids.get(parent) ?? []
    if (!k.length || depth > 4) return
    const total = k.reduce((t, c) => t + width(c), 0) + SUB_GAP * (k.length - 1)
    let x = centreX - total / 2
    for (const c of k) {
      const w = width(c)
      out[c] = { x: x + w / 2 - SUB_WIDTH / 2, y: top }
      row(c, x + w / 2, top + SUB_CARD_HEIGHT + SUB_DROP, depth + 1)
      x += w + SUB_GAP
    }
  }
  for (const [id, p] of Object.entries(place)) row(id, p.x + NODE_WIDTH / 2, p.y + (heights[id] ?? nodeHeight(1)) + SUB_DROP, 0)
  return out
}
