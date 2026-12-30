// One code map per unit: every <name>-service folder, the shared folders below, and `infra` for everything else
// (scripts, deploy, docs, tests, root files). A unit's map holds its own nodes, every relation written in its files,
// and the far end of a relation into another unit as a stub node (external: true), which is how "who uses X" is
// answered across units without a common map. The maps are built from one whole-repo extraction that is thrown away
// (infra/scripts/graphify.mjs build). No dependencies: infra/scripts/graphify.mjs, infra/scripts/check-conventions.mjs and
// infra/oss/export.mjs use it.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

// Most specific first. `infra/shared` is every shared package except store-core (the same split as the Jeffi-ERP repos).
export const SHARED_UNITS = ['infra/shared/store-core', 'infra/shared']
export const CATCH_ALL = 'infra'
// The whole-repo extraction and graphify's AST cache (gitignored); never published.
export const BUILD_DIR = '.graphify-build'
export const MAP_DIR = 'graphify-out'

const SERVICE = /^([a-z0-9][a-z0-9-]*-service)\//
const ALIASES = { 'store-core': 'infra/shared/store-core', packages: 'infra/shared', shared: 'infra/shared', 'ai-platform': 'ai-gateway-service', documents: 'document-service', document: 'document-service' }

// A node with no file (a concept from the docs) belongs to the catch-all, so some map keeps it.
export function unitOf(file = '') {
  if (/(^|\/)graphify-out\//.test(file) || file.startsWith(`${BUILD_DIR}/`)) return null
  return file.match(SERVICE)?.[1] ?? SHARED_UNITS.find(u => file.startsWith(`${u}/`)) ?? CATCH_ALL
}

export const unitsOf = files => [...new Set(files.map(unitOf).filter(Boolean))].sort()

/** The units of a checkout: its service folders, the shared folders it has, then `infra`. */
export function listUnits(root) {
  const services = fs.readdirSync(root, { withFileTypes: true })
    .filter(d => d.isDirectory() && /^[a-z0-9][a-z0-9-]*-service$/.test(d.name)).map(d => d.name).sort()
  return [...services, ...SHARED_UNITS.filter(u => fs.existsSync(path.join(root, u))), CATCH_ALL]
}

export function resolveUnit(name, units) {
  const clean = name.replace(/\/+$/, '')
  return [clean, ALIASES[clean], `${clean}-service`].find(u => units.includes(u)) ?? null
}

export const mapFile = unit => `${unit}/${MAP_DIR}/graph.json`
export const ownsUnit = unit => file => unitOf(file) === unit

// A graph built by a bare graphify run has ids made from the checkout path; no map ever carries one.
const LOCAL_ID = /^(users|home|private_tmp|tmp)_[a-z0-9_]*?(jeffi_?stor|claude_worktrees)/
export const scrubId = id => (LOCAL_ID.test(id) ? `ref_${createHash('sha1').update(id).digest('hex').slice(0, 16)}` : id)

// Cached extractions can carry the absolute path of another checkout of this repo.
export const repoPath = file => (file?.startsWith('/') ? file.replace(/^.*?\/(?=([a-z0-9-]+-service|infra)\/)/, '') : file)

// A published map leaves out what graphify fills in by itself: norm_label, the default weight and confidence_score,
// and a link's source_file when its source node has the same.
const CONFIDENCE_DEFAULT = { EXTRACTED: 1, INFERRED: 0.5, AMBIGUOUS: 0.2 }
const filesOf = graph => new Map(graph.nodes.map(n => [n.id, n.source_file]))

/** Puts back the source_file the compact form leaves to the source node. */
export function restoreSources(graph) {
  const files = filesOf(graph)
  for (const l of graph.links ?? []) {
    if (l.source_file === undefined && files.get(l.source)) l.source_file = files.get(l.source)
  }
  return graph
}

export function compactGraph(graph) {
  const files = filesOf(graph)
  const nodes = graph.nodes.map(({ norm_label, ...n }) => n)
  const links = (graph.links ?? graph.edges ?? []).map(link => {
    const l = { ...link }
    if (l.weight === 1) delete l.weight
    if (l.confidence_score === CONFIDENCE_DEFAULT[l.confidence]) delete l.confidence_score
    if (l.source_file && l.source_file === files.get(l.source)) delete l.source_file
    return l
  })
  const { edges, ...rest } = graph
  return serializeGraph({ ...rest, nodes, links })
}

const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const linkKey = l => `${l.source}\0${l.target}\0${l.relation}\0${l.source_file}\0${l.source_location}`

/**
 * @param graph   a whole-repo extraction, or a union of maps (node-link JSON)
 * @param owns    (sourceFile) => the file belongs to this cut
 * @param allowed (sourceFile) => a stub for this file may appear (the mirror export limits it to exported files)
 */
export function cutGraph(graph, { owns, allowed = () => true }) {
  const relative = x => (x.source_file?.startsWith('/') ? { ...x, source_file: repoPath(x.source_file) } : x)
  const byId = new Map(graph.nodes.map(n => [n.id, relative(n)]))
  const own = new Set([...byId.values()].filter(n => owns(n.source_file ?? '')).map(n => n.id))
  const stubs = new Set()
  const links = []
  for (const raw of graph.links ?? graph.edges ?? []) {
    const file = raw.source_file ?? byId.get(raw.source)?.source_file
    const l = relative(file ? { ...raw, source_file: file } : raw)
    const inFile = !!l.source_file && owns(l.source_file)
    if (!inFile && !(own.has(l.source) && own.has(l.target))) continue
    if (l.source_file && !inFile && !allowed(l.source_file)) continue
    const ends = [l.source, l.target]
    if (!ends.every(id => byId.has(id) && (own.has(id) || !byId.get(id).source_file || allowed(byId.get(id).source_file)))) continue
    for (const id of ends) if (!own.has(id)) stubs.add(id)
    links.push({ ...l, source: scrubId(l.source), target: scrubId(l.target) })
  }
  // No community ids: they renumber on every rebuild. graphify cluster-only assigns local ones.
  const node = id => {
    const { community, external, unit, ...n } = byId.get(id)
    return { ...n, id: scrubId(id) }
  }
  const nodes = [
    ...[...own].map(node),
    ...[...stubs].map(id => ({ ...node(id), external: true, unit: unitOf(byId.get(id).source_file) })),
  ]
  return {
    directed: graph.directed ?? false,
    multigraph: graph.multigraph ?? false,
    graph: {},
    nodes: nodes.sort((a, b) => byKey(a.id, b.id)),
    links: links.sort((a, b) => byKey(linkKey(a), linkKey(b))),
    hyperedges: [],
  }
}

/** The union of unit maps: each node as its own unit has it (a stub only where no map owns it), each relation once. */
export function mergeGraphs(graphs) {
  const nodes = new Map()
  const links = new Map()
  for (const graph of graphs) {
    restoreSources(graph)
    for (const n of graph.nodes) {
      const known = nodes.get(n.id)
      if (!known || (known.external && !n.external)) nodes.set(n.id, n)
    }
    for (const l of graph.links ?? graph.edges ?? []) links.set(linkKey(l), l)
  }
  return {
    directed: false,
    multigraph: false,
    graph: {},
    nodes: [...nodes.values()].map(({ external, unit, community, ...n }) => n).sort((a, b) => byKey(a.id, b.id)),
    links: [...links.values()].sort((a, b) => byKey(linkKey(a), linkKey(b))),
    hyperedges: [],
  }
}

/**
 * Who uses a node: every relation into a node whose label or id matches `name`, from any map, grouped by the unit
 * whose file holds the relation. `maps` is [[unit, graph]].
 */
export function usesOf(maps, name) {
  const wanted = name.toLowerCase()
  const matches = n => n.label?.toLowerCase() === wanted || n.id.toLowerCase() === wanted || n.label?.toLowerCase().replace(/\(\)$/, '') === wanted
  const found = new Map()
  for (const [unit, graph] of maps) {
    const byId = new Map(graph.nodes.map(n => [n.id, n]))
    const targets = new Set(graph.nodes.filter(matches).map(n => n.id))
    for (const l of graph.links ?? []) {
      if (!targets.has(l.target) || l.source === l.target) continue
      const from = byId.get(l.source)
      const file = l.source_file ?? from?.source_file
      if (from?.external || unitOf(file) !== unit) continue
      const target = byId.get(l.target)
      const key = `${unit}\0${file}\0${l.source_location ?? ''}\0${l.source}\0${l.relation}\0${l.target}`
      found.set(key, { unit, file, line: l.source_location, from: from?.label ?? l.source, relation: l.relation, to: target.label ?? target.id, owner: target.external ? target.unit : unit })
    }
  }
  return [...found.values()].sort((a, b) => byKey(`${a.unit}\0${a.file}`, `${b.unit}\0${b.file}`))
}

// One node or link per line: small enough to read, stable to diff.
export function serializeGraph(graph) {
  const list = items => (items.length ? `\n${items.map(i => JSON.stringify(i)).join(',\n')}\n` : '')
  const entries = Object.entries(graph).map(([key, value]) =>
    `${JSON.stringify(key)}:${key === 'nodes' || key === 'links' ? `[${list(value)}]` : JSON.stringify(value)}`)
  return `{${entries.join(',')}}\n`
}
