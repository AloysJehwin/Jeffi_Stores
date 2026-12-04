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

// graphify builds a few ids (shell entry points) from the absolute checkout path; those carry a user name.
const LOCAL_ID = /^(users|home|private_tmp|tmp)_[a-z0-9_]*?(jeffi_?stor|claude_worktrees)/
export const scrubId = id => (LOCAL_ID.test(id) ? `ref_${createHash('sha1').update(id).digest('hex').slice(0, 16)}` : id)

// Cached extractions can carry the absolute path of another checkout of this repo.
export const repoPath = file => (file?.startsWith('/') ? file.replace(/^.*?\/(?=([a-z-]+-service|ai-platform|packages|tests|scripts)\/)/, '') : file)

// Both, on the file text, so graphify's own formatting (and its float weights) is left as written.
export const scrubText = text => text
  .replace(/"((?:users|home|private_tmp|tmp)_[^"\\]+)"/g, (m, id) => `"${scrubId(id)}"`)
  .replace(/("source_file":\s*)"(\/[^"\\]*)"/g, (m, key, file) => `${key}"${repoPath(file)}"`)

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
    const l = relative(raw)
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
export function serializeGraph(g) {
  const list = items => (items.length ? `\n${items.map(i => JSON.stringify(i)).join(',\n')}\n` : '')
  return `{"directed":${g.directed},"multigraph":${g.multigraph},"graph":{},"nodes":[${list(g.nodes)}],"links":[${list(g.links)}],"hyperedges":[]}\n`
}
