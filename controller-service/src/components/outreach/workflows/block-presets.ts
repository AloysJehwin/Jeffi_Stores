import { BUILDERS, instantiateBuilder } from '@controller/lib/outreach/workflows/builders'
import { nodePorts, nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import type { GroupColor, NodeGroup, WorkflowEdge, WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { defaultConfig, edgeId, newNodeId, snap, type SubKind } from './graph-utils'

// Blocks in the palette: a preset is a small graph (nodes, the edges between them) and the frame that goes round it. Dropping
// one adds the nodes, wires them and adds the block; nothing about a block exists at run time.

export interface BlockNode {
  /** Names the node inside the preset (edges and exposed settings point at it). */
  key: string
  type: string
  /** An app action: the node's resource and operation. */
  resource?: string
  operation?: string
  label?: string
  /** Over the manifest's defaults. A `skill` field holds the agent's slug; it becomes this install's agent id. */
  config?: Record<string, unknown>
  /** The card's top-left from the block's top-left. */
  dx: number
  dy: number
}

export interface BlockEdge {
  from: string
  to: string
  /** A sub-node under its parent: the connector kind (the edge runs from the sub-node to the parent). Absent: a main edge. */
  kind?: SubKind
  /** The exit a main edge leaves by; absent: the node's first exit. */
  port?: string
}

export interface BlockPreset {
  /** Stable key; also what the palette's translation looks up (palette.blocks.<id>). */
  id: string
  label: string
  description: string
  color?: GroupColor
  nodes: BlockNode[]
  edges: BlockEdge[]
  /** The fields the block pulls up into its own settings, from the nodes by key. */
  exposed?: { node: string; field: string; label?: string }[]
  /** Set on a preset made from a recipe of lib builders.ts (the older builders): the editor builds it with instantiateBuilder. */
  legacy?: string
}

/** The blocks the palette offers; a preset added here shows under Blocks at once. */
export const BLOCK_PRESETS: BlockPreset[] = [
  // An AI call or an incoming one: the call node only dials or answers; speech and the agent hang under it.
  {
    id: 'ai_call',
    label: 'AI call',
    description: 'A Phone Call with Speech-to-text, an AI Agent and Text-to-speech attached, in one block.',
    color: 'violet',
    nodes: [
      { key: 'call', type: 'phone_call', operation: 'place', dx: 0, dy: 0 },
      { key: 'stt', type: 'speech_to_text', dx: -156, dy: 200 },
      { key: 'agent', type: 'ai_agent', dx: 28, dy: 200 },
      { key: 'tts', type: 'text_to_speech', dx: 212, dy: 200 },
    ],
    edges: [{ from: 'stt', to: 'call', kind: 'stt' }, { from: 'agent', to: 'call', kind: 'agent' }, { from: 'tts', to: 'call', kind: 'tts' }],
    exposed: [{ node: 'call', field: 'to' }, { node: 'agent', field: 'skillId' }],
  },
  {
    id: 'ai_answer',
    label: 'AI answer',
    description: 'Call Flow > Answer call with Speech-to-text, an AI Agent and Text-to-speech attached, in one block.',
    color: 'violet',
    nodes: [
      { key: 'answer', type: 'call_flow', operation: 'answer', dx: 0, dy: 0 },
      { key: 'stt', type: 'speech_to_text', dx: -156, dy: 200 },
      { key: 'agent', type: 'ai_agent', dx: 28, dy: 200 },
      { key: 'tts', type: 'text_to_speech', dx: 212, dy: 200 },
    ],
    edges: [{ from: 'stt', to: 'answer', kind: 'stt' }, { from: 'agent', to: 'answer', kind: 'agent' }, { from: 'tts', to: 'answer', kind: 'tts' }],
    exposed: [{ node: 'agent', field: 'skillId' }],
  },
  // The Showcase site, step by step: facts, copy, pictures, layout, a design check.
  {
    id: 'showcase_site',
    label: 'Showcase site',
    description: 'Showcase: Create site (facts only), Write copy, Find pictures, Compose site and Design QA, wired in a row in one block.',
    color: 'emerald',
    nodes: [
      { key: 'facts', type: 'showcase', resource: 'site', operation: 'create', config: { options: { writeCopy: false, findPictures: false, startDesign: false } }, dx: 0, dy: 0 },
      { key: 'copy', type: 'showcase', resource: 'advanced', operation: 'copy', dx: 320, dy: 0 },
      { key: 'pictures', type: 'showcase', resource: 'advanced', operation: 'pictures', dx: 640, dy: 0 },
      { key: 'compose', type: 'showcase', resource: 'advanced', operation: 'compose', dx: 960, dy: 0 },
      { key: 'qa', type: 'showcase', resource: 'advanced', operation: 'qa', dx: 1280, dy: 0 },
    ],
    edges: [{ from: 'facts', to: 'copy' }, { from: 'copy', to: 'pictures' }, { from: 'pictures', to: 'compose' }, { from: 'compose', to: 'qa' }],
  },
  // The call of the Showcase templates, made of the generic nodes: the Phone Call only dials, the agent talks.
  {
    id: 'showcase_call_agent',
    label: 'Showcase call agent',
    description: 'A Phone Call with Speech-to-text, Text-to-speech and the Showcase AI Agent attached: its Showcase, Contacts and call tools, and a Structured Output with the outcome and any callback time.',
    color: 'violet',
    nodes: [
      { key: 'call', type: 'phone_call', operation: 'place', config: { to: '{{input.phone}}', timeoutMinutes: 60 }, label: 'Showcase call', dx: 0, dy: 0 },
      { key: 'agent', type: 'ai_agent', config: { skillId: 'showcase-offer' }, label: 'Showcase agent', dx: 32, dy: 372 },
      { key: 'stt', type: 'speech_to_text', config: { provider: 'auto' }, dx: -160, dy: 372 },
      { key: 'tts', type: 'text_to_speech', config: { provider: 'auto' }, dx: 224, dy: 372 },
      { key: 'recordConsent', type: 'contacts', operation: 'record_consent', config: { consent: "{{= $fromAI('whatsapp', 'True only if they clearly agreed to WhatsApp messages on this number', 'boolean') }}", wording: 'Agreed to WhatsApp messages in the conversation', source: 'Agent conversation', proof: "{{= $fromAI('quote', 'Their exact words when answering', 'string', '') }}", recordingAck: "{{= $fromAI('recording_ack', 'True if they carried on after hearing the call may be recorded', 'boolean', false) }}", toolName: 'recordConsent' }, dx: -160, dy: 496 },
      { key: 'startPreview', type: 'showcase', resource: 'site', operation: 'create', config: { businessName: "{{= $fromAI('business_name', 'The name of their business', 'string') }}", options: { writeCopy: false, findPictures: false, startDesign: false, sendPreviewLink: true }, toolName: 'startPreview', filler: 'One moment, I am setting up your preview.' }, dx: 32, dy: 496 },
      { key: 'addDetails', type: 'contacts', operation: 'update', config: { ownerName: "{{= $fromAI('owner_name', 'The owner name as they said it', 'string', '') }}", city: "{{= $fromAI('city', 'The city', 'string', '') }}", language: "{{= $fromAI('language', 'Language code: en, hi, ta, te, kn, ml, mr, bn or gu', 'string', '') }}", siteDetails: { businessName: "{{= $fromAI('business_name', 'The name of their business', 'string', '') }}", whatTheyDo: "{{= $fromAI('what_they_do', 'What the business does or sells', 'string', '') }}", audience: "{{= $fromAI('audience', 'Who their customers are', 'string', '') }}", highlights: "{{= $fromAI('highlights', 'Up to 6 things they want to stand out, one per line', 'string', '') }}", phone: "{{= $fromAI('phone', 'A phone number to show on the site', 'string', '') }}", email: "{{= $fromAI('email', 'An email address to show on the site', 'string', '') }}", whatsapp: "{{= $fromAI('whatsapp', 'A WhatsApp number to show on the site', 'string', '') }}", useCalledNumber: "{{= $fromAI('use_called_number', 'True to show the number we called', 'boolean', false) }}", hours: "{{= $fromAI('hours', 'Opening hours', 'string', '') }}", address: "{{= $fromAI('address', 'The business address', 'string', '') }}", style: "{{= $fromAI('style', 'A look they like', 'string', '') }}" }, toolName: 'addDetails' }, dx: 224, dy: 496 },
      { key: 'setAccountEmail', type: 'contacts', operation: 'update', config: { accountEmail: "{{= $fromAI('email', 'The email address they want their account under', 'string') }}", toolName: 'setAccountEmail' }, dx: -160, dy: 576 },
      { key: 'requestChange', type: 'showcase', resource: 'site', operation: 'update', config: { instruction: "{{= $fromAI('instruction', 'What they want changed on the website, in their own words', 'string') }}", toolName: 'requestChange' }, dx: 32, dy: 576 },
      { key: 'getSiteStatus', type: 'showcase', resource: 'site', operation: 'get', config: { toolName: 'getSiteStatus' }, dx: 224, dy: 576 },
      { key: 'publishSite', type: 'showcase', resource: 'site', operation: 'publish', config: { toolName: 'publishSite', filler: 'Putting it live now, one moment.' }, dx: -160, dy: 656 },
      { key: 'phone_call_switch_language', type: 'phone_call', operation: 'switch_language', dx: -160, dy: 736 },
      { key: 'output', type: 'structured_output', config: { fields: [{ name: 'outcome', type: 'string', description: 'How the call went', values: ['interested', 'published', 'callback', 'not_interested', 'wrong_number', 'no_consent'] }, { name: 'callbackAt', type: 'string', description: 'When they asked to be called back: an ISO 8601 date and time with the India offset (+05:30). Empty when they did not ask.' }] }, label: 'Call outcome', dx: 232, dy: 972 },
    ],
    edges: [
      { from: 'agent', to: 'call', kind: 'agent' },
      { from: 'stt', to: 'call', kind: 'stt' },
      { from: 'tts', to: 'call', kind: 'tts' },
      { from: 'recordConsent', to: 'agent', kind: 'tool' },
      { from: 'startPreview', to: 'agent', kind: 'tool' },
      { from: 'addDetails', to: 'agent', kind: 'tool' },
      { from: 'setAccountEmail', to: 'agent', kind: 'tool' },
      { from: 'requestChange', to: 'agent', kind: 'tool' },
      { from: 'getSiteStatus', to: 'agent', kind: 'tool' },
      { from: 'publishSite', to: 'agent', kind: 'tool' },
      { from: 'phone_call_switch_language', to: 'agent', kind: 'tool' },
      { from: 'output', to: 'agent', kind: 'output' },
    ],
    exposed: [{ node: 'call', field: 'to' }, { node: 'agent', field: 'skillId' }],
  },
]

/** The older builders still made of current node types; once their types are retired they leave the palette by themselves. */
function legacyPresets(): BlockPreset[] {
  return Object.entries(BUILDERS)
    .filter(([, r]) => r.parts.every(p => { const s = nodeSpec(p.type); return !!s && !s.deprecated }))
    .map(([kind, r]) => ({ id: kind, label: r.label, description: r.description, nodes: [], edges: [], legacy: kind }))
}

/** Every block the palette lists. */
export const blockPresets = (): BlockPreset[] => [...BLOCK_PRESETS, ...legacyPresets()]

const freeId = (base: string, taken: Set<string>): string => newNodeId(base, taken)

/** What a new block adds to a graph: nodes (the entry node first), their edges and the group. Null for a preset with no nodes. `agents` is slug -> id. */
export function instantiateBlock(preset: BlockPreset, graph: WorkflowGraph, at: { x: number; y: number }, opts: { agents?: Record<string, string> } = {}): { nodes: WorkflowNode[]; edges: WorkflowEdge[]; group: NodeGroup } | null {
  if (preset.legacy) return instantiateBuilder(preset.legacy, graph, at, opts)
  if (!preset.nodes.length) return null
  const taken = new Set(graph.nodes.map(n => n.id))
  const ids = new Map<string, string>()
  const nodes: WorkflowNode[] = []
  for (const p of preset.nodes) {
    const id = freeId(p.type, taken)
    taken.add(id)
    ids.set(p.key, id)
    const config = defaultConfig(p.type, { ...(p.resource ? { resource: p.resource } : {}), ...(p.operation ? { operation: p.operation } : {}), ...(p.config ? JSON.parse(JSON.stringify(p.config)) : {}) })
    for (const f of nodeSpec(p.type)?.fields ?? []) if (f.kind === 'skill' && typeof config[f.key] === 'string') config[f.key] = opts.agents?.[config[f.key] as string] ?? ''
    nodes.push({ id, type: p.type, ...(p.label ? { label: p.label } : {}), config, position: { x: snap(at.x + p.dx), y: snap(at.y + p.dy) } })
  }
  const byKey = new Map(preset.nodes.map((p, i) => [p.key, nodes[i]]))
  const edges: WorkflowEdge[] = []
  for (const e of preset.edges) {
    const from = byKey.get(e.from)
    const to = byKey.get(e.to)
    if (!from || !to) continue
    if (e.kind) edges.push({ id: edgeId(from.id, e.kind, to.id), from: from.id, fromPort: e.kind, to: to.id, kind: e.kind })
    else {
      const port = e.port ?? nodePorts(from)[0] ?? 'out'
      edges.push({ id: edgeId(from.id, port, to.id), from: from.id, fromPort: port, to: to.id })
    }
  }
  // The entry node is the first one that is not a sub-node, so the block hangs in the flow by it.
  const sub = new Set(preset.edges.filter(e => e.kind).map(e => e.from))
  const entry = nodes.findIndex((_, i) => !sub.has(preset.nodes[i].key))
  const ordered = entry > 0 ? [nodes[entry], ...nodes.filter((_, i) => i !== entry)] : nodes
  const exposed = (preset.exposed ?? []).flatMap(x => {
    const node = byKey.get(x.node)
    return node ? [{ node: node.id, field: x.field, ...(x.label ? { label: x.label } : {}) }] : []
  })
  const group: NodeGroup = {
    id: freeId('builder', new Set((graph.groups ?? []).map(g => g.id))),
    label: preset.label,
    ...(preset.description ? { description: preset.description } : {}),
    ...(preset.color ? { color: preset.color } : {}),
    ...(exposed.length ? { exposed } : {}),
    nodes: nodes.map(n => n.id),
  }
  return { nodes: ordered, edges, group }
}
