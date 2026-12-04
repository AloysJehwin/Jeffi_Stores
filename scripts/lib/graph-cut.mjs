// Per-service graphs are cuts of the merged graph (graphify-out/, a whole-repo extraction): a unit's own nodes, every
// relation written in its files, and the far end of a cross-service relation as a stub node (external: true).
// No dependencies: scripts/graphify.mjs, scripts/check-conventions.mjs and oss/export.mjs use it.
import { createHash } from 'node:crypto'

export const MERGED_DIR = 'graphify-out'

// `packages` is every shared package except store-core (the same split as the Jeffi-ERP repos).
export const UNITS = [
  'controller-service', 'storefront-service', 'admin-service', 'business-service', 'showcase-service',
  'messaging-service', 'document-service', 'public-api-service', 'mobile-service', 'voice-service',
  'ai-platform', 'packages/store-core', 'packages',
]

const ALIASES = { 'store-core': 'packages/store-core', documents: 'document-service', document: 'document-service' }

export function resolveUnit(name) {
  const clean = name.replace(/\/+$/, '')
  return [clean, ALIASES[clean], `${clean}-service`].find(u => UNITS.includes(u)) ?? null
}

export function unitOf(file) {
  if (file.startsWith('packages/store-core/')) return 'packages/store-core'
  return UNITS.find(u => file.startsWith(`${u}/`)) ?? null
}

export const unitsOf = files => UNITS.filter(u => files.some(f => unitOf(f) === u))

// A graph built by a bare graphify run has ids made from the checkout path; the export never publishes one.
const LOCAL_ID = /^(users|home|private_tmp|tmp)_[a-z0-9_]*?(jeffi_?stor|claude_worktrees)/
export const scrubId = id => (LOCAL_ID.test(id) ? `ref_${createHash('sha1').update(id).digest('hex').slice(0, 16)}` : id)

// Cached extractions can carry the absolute path of another checkout of this repo.
export const repoPath = file => (file?.startsWith('/') ? file.replace(/^.*?\/(?=([a-z-]+-service|ai-platform|packages|tests|scripts)\/)/, '') : file)

// The committed graph leaves out what graphify fills in by itself, to stay well under GitHub's file limit:
// norm_label, the default weight and confidence_score, and a link's source_file when its source node has the same.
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
  const links = graph.links.map(link => {
    const l = { ...link }
    if (l.weight === 1) delete l.weight
    if (l.confidence_score === CONFIDENCE_DEFAULT[l.confidence]) delete l.confidence_score
    if (l.source_file && l.source_file === files.get(l.source)) delete l.source_file
    return l
  })
  return serializeGraph({ ...graph, nodes, links })
}

const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const linkKey = l => `${l.source}\0${l.target}\0${l.relation}\0${l.source_file}\0${l.source_location}`

/**
 * @param graph   the merged graph (node-link JSON)
 * @param owns    (sourceFile) => the file belongs to this cut
 * @param allowed (sourceFile) => a stub for this file may appear (the mirror export limits it to exported files)
 */
export function cutGraph(graph, { owns, allowed = () => true }) {
  const relative = x => (x.source_file?.startsWith('/') ? { ...x, source_file: repoPath(x.source_file) } : x)
  const byId = new Map(graph.nodes.map(n => [n.id, relative(n)]))
  const own = new Set([...byId.values()].filter(n => n.source_file && owns(n.source_file)).map(n => n.id))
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
    const { community, ...n } = byId.get(id)
    return { ...n, id: scrubId(id) }
  }
  const nodes = [
    ...[...own].map(node),
    ...[...stubs].map(id => ({ ...node(id), external: true, unit: unitOf(byId.get(id).source_file || '') })),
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

export const ownsUnit = unit => file => unitOf(file) === unit

// One node or link per line: small enough to read, stable to diff.
export function serializeGraph(graph) {
  const list = items => (items.length ? `\n${items.map(i => JSON.stringify(i)).join(',\n')}\n` : '')
  const entries = Object.entries(graph).map(([key, value]) =>
    `${JSON.stringify(key)}:${key === 'nodes' || key === 'links' ? `[${list(value)}]` : JSON.stringify(value)}`)
  return `{${entries.join(',')}}\n`
}
