export const NODE_WIDTH = 224
export const COL_GAP = 96
export const ROW_GAP = 40
/** Card height: header plus a row per exit. */
export const nodeHeight = (ports: number) => 64 + Math.max(0, ports) * 20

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
