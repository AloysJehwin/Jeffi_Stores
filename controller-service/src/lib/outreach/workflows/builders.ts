import { nodeSpec, type SubNodeKind } from './node-manifest'
import { GROUP_COLORS, isMainEdge, type ExposedSetting, type NodeGroup, type WorkflowEdge, type WorkflowGraph, type WorkflowNode } from './types'

// Builders (infra/docs/plans/WORKFLOW_BUILDER_NODES.md): a frame around nodes that make one thing, like a call with its speech engines
// and AI Agent. Layout and editing only: the engine, the validator and the dry run never read graph.groups, so a builder runs
// as the plain nodes inside it. Light: the editor and Ask AI both use this.

export interface BuilderPart {
  key: string
  type: string
  /** Over the manifest's defaults. An agent field holds the agent's slug. */
  config?: Record<string, unknown>
  /** A sub-node: attached to the part `to` by an edge of `kind`. */
  attach?: { to: string; kind: SubNodeKind }
  /** A step that runs after another part: joined by a main edge from that part's `ok` exit. */
  after?: string
  /** Offset of the card's top-left from the first part's. */
  dx: number
  dy: number
}

export interface BuilderRecipe {
  label: string
  description: string
  parts: BuilderPart[]
  /** The builder's own settings: parameters of its parts, by part key. */
  exposed: { part: string; field: string }[]
}

// Three 168px sub-cards with 16px gaps, centred under a 224px call card.
const SPEECH_ROW = (main: string): BuilderPart[] => [
  { key: main, type: '', dx: 0, dy: 0 },
  { key: 'stt', type: 'voice.stt', attach: { to: main, kind: 'stt' }, dx: -156, dy: 200 },
  { key: 'agent', type: 'agent.voice', attach: { to: main, kind: 'agent' }, dx: 28, dy: 200 },
  { key: 'tts', type: 'voice.tts', attach: { to: main, kind: 'tts' }, dx: 212, dy: 200 },
]
const withMain = (type: string, key: string): BuilderPart[] => SPEECH_ROW(key).map(p => (p.key === key ? { ...p, type } : p))

// Showcase steps in a row, 224px cards with 96px between.
const STEPS = ['facts', 'copy', 'pictures', 'compose', 'qa']
const SHOWCASE_PARTS: BuilderPart[] = STEPS.map((k, i) => ({ key: k, type: `showcase.${k}`, ...(i ? { after: STEPS[i - 1] } : {}), dx: i * 320, dy: 0 }))

// The Showcase call: speech and agent under its card (exits folded to six rows), the tools in three columns under them.
export const SHOWCASE_OUTCOMES = ['interested', 'published', 'callback', 'not_interested', 'wrong_number', 'no_consent']
export const SHOWCASE_TOOLS = ['recordConsent', 'startPreview', 'addDetails', 'setAccountEmail', 'requestChange', 'getSiteStatus', 'publishSite', 'scheduleCallback', 'markOutcome', 'switchLanguage']
const SHOWCASE_INSTRUCTION = 'Before the call ends, record exactly one outcome with setOutcome: interested (they agreed to see their free preview and you started it with startPreview), published (they agreed to put the site live and you ran publishSite), callback (they asked for another time: book it with scheduleCallback first), not_interested (they said no), wrong_number (this is not the business), no_consent (open to it, but they did not agree to WhatsApp messages).'
const TOOL_CONFIG: Record<string, Record<string, unknown>> = {
  startPreview: { timeoutSeconds: 30, filler: 'One moment, I am setting up your preview.' },
  publishSite: { timeoutSeconds: 30, filler: 'Putting it live now, one moment.' },
}
const COLUMNS = [-160, 32, 224]
const SHOWCASE_AGENT_PARTS: BuilderPart[] = [
  { key: 'call', type: 'call.place', config: { exits: 'outcomes', outcomes: SHOWCASE_OUTCOMES, timeoutMinutes: 60 }, dx: 0, dy: 0 },
  { key: 'stt', type: 'voice.stt', attach: { to: 'call', kind: 'stt' }, dx: COLUMNS[0], dy: 264 },
  { key: 'agent', type: 'agent.voice', config: { skillId: 'showcase-offer', instruction: SHOWCASE_INSTRUCTION }, attach: { to: 'call', kind: 'agent' }, dx: COLUMNS[1], dy: 264 },
  { key: 'tts', type: 'voice.tts', attach: { to: 'call', kind: 'tts' }, dx: COLUMNS[2], dy: 264 },
  ...SHOWCASE_TOOLS.map((name, i): BuilderPart => ({ key: name, type: `tool.${name}`, config: TOOL_CONFIG[name], attach: { to: 'agent', kind: 'tool' }, dx: COLUMNS[i % 3], dy: 392 + Math.floor(i / 3) * 80 })),
]

const on = (part: string, ...fields: string[]) => fields.map(field => ({ part, field }))
const AGENT_SETTINGS = [...on('agent', 'skillId', 'instruction', 'greeting', 'language'), ...on('tts', 'voice')]

export const BUILDERS: Record<string, BuilderRecipe> = {
  'builder.call': {
    label: 'AI call',
    description: 'A Call with Speech-to-text, an AI Agent and Text-to-speech attached, in one builder.',
    parts: withMain('call.place', 'call'),
    exposed: [...on('call', 'to'), ...AGENT_SETTINGS],
  },
  'builder.answer': {
    label: 'AI answer',
    description: 'Answer call with Speech-to-text, an AI Agent and Text-to-speech attached, in one builder.',
    parts: withMain('call.answer', 'answer'),
    exposed: AGENT_SETTINGS,
  },
  'builder.showcase': {
    label: 'Showcase site',
    description: 'Business facts, Write copy, Find pictures, Compose site and Design QA, wired in a row in one builder.',
    parts: SHOWCASE_PARTS,
    exposed: [...on('facts', 'businessName', 'whatTheyDo', 'city', 'language'), ...on('compose', 'style', 'timeoutMinutes')],
  },
  'builder.showcase_agent': {
    label: 'Showcase agent',
    description: 'The Showcase offer call: a Call with outcome exits, Speech-to-text, the Showcase AI Agent with its tools, and Text-to-speech.',
    parts: SHOWCASE_AGENT_PARTS,
    exposed: [...on('call', 'to'), ...on('agent', 'greeting', 'instruction', 'language'), ...on('tts', 'voice')],
  },
}

export const isBuilder = (type: string): boolean => Object.hasOwn(BUILDERS, type)

const MAX_GROUPS = 50
export const MAX_GROUP_LABEL = 80
export const MAX_GROUP_DESCRIPTION = 300
export const MAX_EXPOSED = 12

/** The graph the engine runs: a builder is its plain nodes, so expanding one only drops the boxes. */
export function expandBuilders(graph: WorkflowGraph): WorkflowGraph {
  const { groups: _groups, ...rest } = graph
  return rest
}

export const groupOf = (graph: Pick<WorkflowGraph, 'groups'>, nodeId: string): NodeGroup | undefined => graph.groups?.find(g => g.nodes.includes(nodeId))

const freeId = (base: string, taken: Set<string>): string => {
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}_${i}`
    if (!taken.has(id)) return id
  }
}

const defaults = (type: string): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const f of nodeSpec(type)?.fields ?? []) if (f.default !== undefined) out[f.key] = Array.isArray(f.default) ? [...f.default] : f.default
  return out
}

/** A part's parameters; the agent it names by slug becomes this install's id, empty when it has none. */
function partConfig(p: BuilderPart, agents: Record<string, string>): Record<string, unknown> {
  const config: Record<string, unknown> = { ...defaults(p.type), ...(p.config ? JSON.parse(JSON.stringify(p.config)) : {}) }
  for (const f of nodeSpec(p.type)?.fields ?? []) if (f.kind === 'skill' && typeof config[f.key] === 'string') config[f.key] = agents[config[f.key] as string] ?? ''
  return config
}

/** A new builder of `kind` with its top-left part at `at`: the nodes, the edges and the group. Null for an unknown kind. `agents` is slug -> id. */
export function instantiateBuilder(kind: string, graph: WorkflowGraph, at: { x: number; y: number }, opts: { agents?: Record<string, string> } = {}): { nodes: WorkflowNode[]; edges: WorkflowEdge[]; group: NodeGroup } | null {
  const recipe = isBuilder(kind) ? BUILDERS[kind] : null
  if (!recipe) return null
  const taken = new Set(graph.nodes.map(n => n.id))
  const ids = new Map<string, string>()
  const nodes: WorkflowNode[] = []
  for (const p of recipe.parts) {
    const id = freeId(p.key, taken)
    taken.add(id)
    ids.set(p.key, id)
    nodes.push({ id, type: p.type, config: partConfig(p, opts.agents ?? {}), position: { x: at.x + p.dx, y: at.y + p.dy } })
  }
  const edges: WorkflowEdge[] = recipe.parts
    .filter(p => p.attach)
    .map(p => {
      const from = ids.get(p.key)!
      const to = ids.get(p.attach!.to)!
      return { id: `e_${from}_${p.attach!.kind}_${to}`, from, fromPort: p.attach!.kind, to, kind: p.attach!.kind }
    })
  for (const p of recipe.parts) {
    if (!p.after) continue
    const from = ids.get(p.after)!
    const to = ids.get(p.key)!
    edges.push({ id: `e_${from}_ok_${to}`, from, fromPort: 'ok', to })
  }
  const group: NodeGroup = {
    id: freeId('builder', new Set((graph.groups ?? []).map(g => g.id))),
    label: recipe.label,
    preset: kind,
    exposed: recipe.exposed.map(e => ({ node: ids.get(e.part)!, field: e.field })),
    nodes: nodes.map(n => n.id),
  }
  return { nodes, edges, group }
}

/** Exposed settings that point at a member's own parameter, once each, 12 at most. `members` is node id -> type. */
export function cleanExposed(raw: unknown, members: ReadonlyMap<string, string>): ExposedSetting[] {
  const out: ExposedSetting[] = []
  const seen = new Set<string>()
  for (const e of Array.isArray(raw) ? raw : []) {
    if (out.length >= MAX_EXPOSED) break
    const r = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>
    const node = String(r.node ?? '')
    const field = String(r.field ?? '')
    const type = members.get(node)
    if (!type || seen.has(`${node}\u0000${field}`) || !nodeSpec(type)?.fields.some(f => f.key === field)) continue
    seen.add(`${node}\u0000${field}`)
    const label = typeof r.label === 'string' ? r.label.trim().slice(0, MAX_GROUP_LABEL) : ''
    out.push({ node, field, ...(label ? { label } : {}) })
  }
  return out
}

/** A stored builder's own fields: bounded, unknown values dropped. */
function ownFields(r: Record<string, unknown>, members: ReadonlyMap<string, string>): Omit<NodeGroup, 'id' | 'nodes'> {
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const label = text(r.label, MAX_GROUP_LABEL)
  const description = text(r.description, MAX_GROUP_DESCRIPTION)
  const color = GROUP_COLORS.find(c => c === r.color)
  const preset = typeof r.preset === 'string' && isBuilder(r.preset) ? r.preset : ''
  const exposed = cleanExposed(r.exposed, members)
  return { ...(label ? { label } : {}), ...(description ? { description } : {}), ...(color ? { color } : {}), ...(preset ? { preset } : {}), ...(exposed.length ? { exposed } : {}) }
}

/** A pasted builder under new ids, its settings pointing at the copies. Null when none of its nodes came along. */
export function copyGroup(g: NodeGroup, id: string, ids: ReadonlyMap<string, string>, nodes: readonly WorkflowNode[]): NodeGroup | null {
  const members = g.nodes.map(n => ids.get(n)).filter((n): n is string => !!n)
  if (!members.length) return null
  const types = new Map(nodes.filter(n => members.includes(n.id)).map(n => [n.id, n.type]))
  const exposed = (Array.isArray(g.exposed) ? g.exposed : []).map(e => ({ ...e, node: ids.get(e?.node) ?? '' }))
  return { id, ...ownFields({ ...g, exposed }, types), nodes: members }
}

/** What the Builder panel changes; an emptied value drops its key. */
export type GroupPatch = Partial<Pick<NodeGroup, 'label' | 'description' | 'color' | 'exposed'>>

// Text is trimmed when stored (cleanGroups), not here: trimming would eat the space being typed.
export function patchGroup(graph: WorkflowGraph, groupId: string, patch: GroupPatch): WorkflowGraph {
  const types = new Map(graph.nodes.map(n => [n.id, n.type]))
  const apply = (g: NodeGroup): NodeGroup => {
    const next: NodeGroup = { ...g }
    if (patch.label !== undefined) next.label = patch.label.slice(0, MAX_GROUP_LABEL)
    if (patch.description !== undefined) next.description = patch.description.slice(0, MAX_GROUP_DESCRIPTION)
    if (patch.color !== undefined) next.color = patch.color
    if (patch.exposed !== undefined) next.exposed = cleanExposed(patch.exposed, new Map(g.nodes.map(id => [id, types.get(id) ?? ''])))
    if (!next.label) delete next.label
    if (!next.description) delete next.description
    if (!next.exposed?.length) delete next.exposed
    return next
  }
  return { ...graph, groups: (graph.groups ?? []).map(g => (g.id === groupId ? apply(g) : g)) }
}

/** The nodes that must share a builder with `ids`: each one's attached sub-nodes, and a sub-node's parent with all of its own. */
export function withAttached(graph: WorkflowGraph, ids: Iterable<string>): string[] {
  const subs = graph.edges.filter(e => !isMainEdge(e))
  const out = new Set<string>()
  const stack = [...ids]
  while (stack.length) {
    const id = stack.pop()!
    if (out.has(id)) continue
    out.add(id)
    for (const e of subs) {
      if (e.to === id && !out.has(e.from)) stack.push(e.from)
      if (e.from === id && !out.has(e.to)) stack.push(e.to)
    }
  }
  return graph.nodes.filter(n => out.has(n.id)).map(n => n.id)
}

/**
 * Puts `ids` (and what is attached to them) in one builder: the builder one of them is already in, else a new one.
 * They leave any other builder; a builder left empty goes. Returns the graph and the builder's id.
 */
export function groupNodes(graph: WorkflowGraph, ids: string[], label?: string, description?: string): { graph: WorkflowGraph; groupId: string | null } {
  const members = withAttached(graph, ids)
  if (!members.length) return { graph, groupId: null }
  const groups = graph.groups ?? []
  const into = groups.find(g => g.nodes.some(id => members.includes(id)))
  const id = into?.id ?? freeId('builder', new Set(groups.map(g => g.id)))
  const rest = groups.map(g => (g.id === id ? g : trimExposed({ ...g, nodes: g.nodes.filter(n => !members.includes(n)) }))).filter(g => g.id === id || g.nodes.length)
  const named = {
    ...(label?.trim() ? { label: label.trim().slice(0, MAX_GROUP_LABEL) } : {}),
    ...(description?.trim() ? { description: description.trim().slice(0, MAX_GROUP_DESCRIPTION) } : {}),
  }
  const next = into
    ? rest.map(g => (g.id === id ? { ...g, nodes: [...new Set([...g.nodes, ...members])], ...named } : g))
    : [...rest, { id, ...named, nodes: members }]
  return { graph: { ...graph, groups: next }, groupId: id }
}

const CALL_TYPES = ['call.place', 'call.answer']
const SHOWCASE_SKILL = 'showcase-offer'

/** Calls with parts attached and none of it in a builder yet. Calls that share a part come as one. */
export function looseCalls(graph: WorkflowGraph): { call: WorkflowNode; members: string[] }[] {
  const taken = new Set((graph.groups ?? []).flatMap(g => g.nodes))
  const out: { call: WorkflowNode; members: string[] }[] = []
  for (const call of graph.nodes) {
    if (!CALL_TYPES.includes(call.type)) continue
    const members = withAttached(graph, [call.id])
    if (members.length < 2 || members.some(id => taken.has(id))) continue
    for (const id of members) taken.add(id)
    out.push({ call, members })
  }
  return out
}

/** One builder per loose call, with its recipe's settings. `agents` is slug -> id; `nameOf` is the call's name on the canvas. */
export function groupCallParts(graph: WorkflowGraph, opts: { agents?: Record<string, string>; nameOf?: (call: WorkflowNode) => string } = {}): { graph: WorkflowGraph; groupIds: string[] } {
  const showcase = [SHOWCASE_SKILL, opts.agents?.[SHOWCASE_SKILL]].filter(Boolean)
  let next = graph
  const groupIds: string[] = []
  for (const { call, members } of looseCalls(graph)) {
    const parts = graph.nodes.filter(n => members.includes(n.id))
    const preset = parts.some(n => showcase.includes(n.config?.skillId as string)) ? 'builder.showcase_agent' : call.type === 'call.answer' ? 'builder.answer' : 'builder.call'
    const recipe = BUILDERS[preset]
    const wanted = recipe.exposed.map(e => {
      const type = recipe.parts.find(p => p.key === e.part)!.type
      return { node: (CALL_TYPES.includes(type) ? call : parts.find(n => n.type === type))?.id, field: e.field }
    })
    const exposed = cleanExposed(wanted, new Map(parts.map(n => [n.id, n.type])))
    const made = groupNodes(next, members, opts.nameOf?.(call) || call.label || recipe.label)
    const id = made.groupId!
    groupIds.push(id)
    next = { ...made.graph, groups: made.graph.groups!.map(g => (g.id === id ? { ...g, preset, ...(exposed.length ? { exposed } : {}) } : g)) }
  }
  return { graph: next, groupIds }
}

/** Removes a builder; its nodes stay where they are. */
export function ungroup(graph: WorkflowGraph, groupId: string): WorkflowGraph {
  const groups = (graph.groups ?? []).filter(g => g.id !== groupId)
  return withGroups(graph, groups)
}

/** Takes nodes out of their builders (a builder left empty goes). */
export function removeFromGroups(graph: WorkflowGraph, nodeIds: Iterable<string>): WorkflowGraph {
  const drop = new Set(nodeIds)
  return withGroups(graph, (graph.groups ?? []).map(g => ({ ...g, nodes: g.nodes.filter(n => !drop.has(n)) })))
}

/** Drops members that are no longer nodes, and builders left empty. */
export function pruneGroups(graph: WorkflowGraph): WorkflowGraph {
  if (!graph.groups) return graph
  const ids = new Set(graph.nodes.map(n => n.id))
  const groups = graph.groups.map(g => ({ ...g, nodes: g.nodes.filter(n => ids.has(n)) }))
  if (groups.every((g, i) => g.nodes.length === graph.groups![i].nodes.length) && groups.every(g => g.nodes.length)) return graph
  return withGroups(graph, groups)
}

/** A builder's settings follow its members: one pointing at a node that left goes. */
function trimExposed(g: NodeGroup): NodeGroup {
  if (!g.exposed) return g
  const exposed = g.exposed.filter(e => g.nodes.includes(e.node))
  if (exposed.length === g.exposed.length) return g
  const { exposed: _old, ...rest } = g
  return exposed.length ? { ...rest, exposed } : rest
}

const withGroups = (graph: WorkflowGraph, groups: NodeGroup[]): WorkflowGraph => {
  const kept = groups.filter(g => g.nodes.length).map(trimExposed)
  const { groups: _old, ...rest } = graph
  return kept.length ? { ...rest, groups: kept } : rest
}

/** Builders as stored: bounded, members that are nodes, each node in one builder at most; omitted when there are none. */
export function cleanGroups(raw: unknown, graphNodes: Iterable<Pick<WorkflowNode, 'id' | 'type'>>): Pick<WorkflowGraph, 'groups'> {
  if (!Array.isArray(raw) || !raw.length) return {}
  const known = new Map([...graphNodes].map(n => [n.id, n.type]))
  const placed = new Set<string>()
  const seen = new Set<string>()
  const groups: NodeGroup[] = []
  for (const g of raw.slice(0, MAX_GROUPS)) {
    if (!g || typeof g !== 'object' || Array.isArray(g)) continue
    const r = g as Record<string, unknown>
    const id = String(r.id ?? '').slice(0, 60)
    if (!id || seen.has(id)) continue
    const nodes = (Array.isArray(r.nodes) ? r.nodes : []).map(String).filter(n => known.has(n) && !placed.has(n))
    if (!nodes.length) continue
    seen.add(id)
    for (const n of nodes) placed.add(n)
    groups.push({ id, ...ownFields(r, new Map(nodes.map(n => [n, known.get(n)!]))), nodes: [...new Set(nodes)] })
  }
  return groups.length ? { groups } : {}
}
