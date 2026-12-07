import { nodePorts } from './node-manifest'
import { isMainEdge, type GraphIssue, type WorkflowGraph } from './types'

// Structure of "Do at once" (flow.parallel) and Merge (flow.merge): pure reads over a graph, shared by the engine and validate.ts.

const PARALLEL = 'flow.parallel'
const MERGE = 'flow.merge'

interface Walk {
  /** Merges reached at depth 0, by exit. */
  merges: Map<string, Set<string>>
  /** Nodes of each exit's branch, nested branches and their merges included. */
  members: Map<string, Set<string>>
  /** A path that goes nowhere without a merge or an end. */
  dangling: { nodeId: string; port: string }[]
}

/** Follows every exit of a parallel node: depth counts parallels opened and merges closed on the way. */
function walk(g: WorkflowGraph, parallelId: string): Walk {
  const byId = new Map(g.nodes.map(n => [n.id, n]))
  const w: Walk = { merges: new Map(), members: new Map(), dangling: [] }
  const p = byId.get(parallelId)
  if (!p) return w
  for (const exit of nodePorts(p)) {
    const first = g.edges.find(e => isMainEdge(e) && e.from === parallelId && e.fromPort === exit)
    const members = new Set<string>()
    const merges = new Set<string>()
    w.members.set(exit, members)
    w.merges.set(exit, merges)
    if (!first) continue
    const seen = new Set<string>()
    const stack: [string, number][] = [[first.to, 0]]
    while (stack.length) {
      const [id, depth] = stack.pop()!
      const key = `${id}@${depth}`
      if (seen.has(key)) continue
      seen.add(key)
      const n = byId.get(id)
      if (!n) continue
      if (n.type === MERGE && depth === 0) {
        merges.add(id)
        members.add(id)
        continue
      }
      members.add(id)
      const ports = nodePorts(n)
      const next = n.type === PARALLEL ? depth + 1 : n.type === MERGE ? depth - 1 : depth
      for (const port of ports) {
        const e = g.edges.find(x => isMainEdge(x) && x.from === id && x.fromPort === port)
        if (e) stack.push([e.to, next])
        // A Merge without a time limit never leaves by "timeout".
        else if (port !== 'error' && port !== 'failed' && !(n.type === MERGE && port === 'timeout' && !(Number(n.config?.timeoutMinutes) > 0))) w.dangling.push({ nodeId: id, port })
      }
    }
  }
  return w
}

/** The merge that closes a parallel node: where every one of its branches arrives; null when it has none (all branches end). */
export function closingMerge(g: WorkflowGraph, parallelId: string): string | null {
  const all = new Set<string>()
  for (const s of walk(g, parallelId).merges.values()) for (const id of s) all.add(id)
  return all.size === 1 ? [...all][0] : null
}

/** Structure rules for publishing: structured fork and join, nothing crossing between branches. */
export function parallelIssues(g: WorkflowGraph): GraphIssue[] {
  const out: GraphIssue[] = []
  const err = (nodeId: string, message: string, field?: string) => out.push({ nodeId, message, ...(field ? { field } : {}) })
  const parallels = g.nodes.filter(n => n.type === PARALLEL)
  const merges = g.nodes.filter(n => n.type === MERGE)
  if (!parallels.length && !merges.length) return out
  for (const n of [...parallels, ...merges]) {
    if (n.disabled) err(n.id, 'This step cannot be turned off: the branches need it', 'disabled')
    if (n.pinned) err(n.id, 'This step cannot have a pinned output', 'pinned')
    if (n.settings?.retry || n.settings?.timeoutSeconds || (n.settings?.onError && n.settings.onError !== 'errorOutput')) err(n.id, 'This step has no retry, time limit or error setting', 'settings')
  }
  const closes = new Map<string, string[]>()
  for (const p of parallels) {
    const exits = nodePorts(p)
    const named = Array.isArray(p.config?.branches) ? (p.config.branches as unknown[]).filter(v => typeof v === 'string' && v.trim()).length : 2
    if (named < 2 || named > 5) err(p.id, 'A "Do at once" step has two to five branches', 'branches')
    for (const x of exits) if (!g.edges.some(e => isMainEdge(e) && e.from === p.id && e.fromPort === x)) err(p.id, `Connect the "${x}" branch`)
    const w = walk(g, p.id)
    const found = new Set<string>()
    for (const s of w.merges.values()) for (const id of s) found.add(id)
    if (found.size > 1) err(p.id, 'The branches do not all meet at the same Merge')
    else if (found.size === 1) {
      const id = [...found][0]
      closes.set(id, [...(closes.get(id) ?? []), p.id])
      for (const [exit, s] of w.merges) if (g.edges.some(e => isMainEdge(e) && e.from === p.id && e.fromPort === exit) && !s.has(id)) err(p.id, `The "${exit}" branch never reaches the Merge`)
      if (g.nodes.some(n => n.type === 'end' && [...w.members.values()].some(m => m.has(n.id)))) err(p.id, 'A branch that reaches the Merge cannot also end the run with an End node')
    }
    for (const d of w.dangling) err(d.nodeId, `The "${d.port}" exit goes nowhere inside a "Do at once" step: connect it to the Merge or to an End`)
    // No connection crosses between branches, or enters one from outside.
    const exitsList = [...w.members.entries()]
    for (let i = 0; i < exitsList.length; i++) {
      for (let j = i + 1; j < exitsList.length; j++) {
        for (const id of exitsList[i][1]) if (exitsList[j][1].has(id) && !found.has(id)) err(id, `A connection crosses from the "${exitsList[i][0]}" branch to the "${exitsList[j][0]}" branch`)
      }
    }
    const inside = new Set<string>([p.id])
    for (const s of w.members.values()) for (const id of s) inside.add(id)
    for (const e of g.edges) if (isMainEdge(e) && inside.has(e.to) && e.to !== p.id && !inside.has(e.from)) err(e.to, 'A connection enters a "Do at once" branch from outside it')
  }
  for (const m of merges) {
    const by = closes.get(m.id) ?? []
    if (by.length === 0) err(m.id, 'This Merge closes no "Do at once" step')
    else if (by.length > 1) err(m.id, 'This Merge closes more than one "Do at once" step')
    const mode = m.config?.mode
    if (mode !== undefined && mode !== '' && !['all', 'first', 'n'].includes(String(mode))) err(m.id, 'Wait for must be all, first or a number', 'mode')
    if (mode === 'n') {
      const c = Number(m.config?.count ?? 2)
      const p = by.length === 1 ? parallels.find(x => x.id === by[0]) : null
      if (!Number.isInteger(c) || c < 1) err(m.id, 'How many is a whole number from 1', 'count')
      else if (p && c > nodePorts(p).length) err(m.id, `How many is at most ${nodePorts(p).length}, the branches in front of it`, 'count')
    }
  }
  return out
}

/** Two branches that set the same run value race; a warning, not a block. */
export function parallelWarnings(g: WorkflowGraph): GraphIssue[] {
  const out: GraphIssue[] = []
  for (const p of g.nodes.filter(n => n.type === PARALLEL)) {
    const w = walk(g, p.id)
    const owner = new Map<string, string>()
    for (const [exit, members] of w.members) {
      for (const id of members) {
        const n = g.nodes.find(x => x.id === id)
        if (!n) continue
        const names = n.type === 'set' && n.config?.values && typeof n.config.values === 'object' ? Object.keys(n.config.values as object) : []
        for (const name of names) {
          const prior = owner.get(name)
          if (prior && prior !== exit) out.push({ nodeId: id, message: `Two branches set {{vars.${name}}}; the last one to finish wins` })
          owner.set(name, exit)
        }
      }
    }
  }
  return out
}
