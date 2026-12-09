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

/**
 * The blocks the palette offers. Add a preset here (WP6: "Showcase call agent"); it shows under Blocks at once.
 * Example:
 *   { id: 'showcase_call_agent', label: 'Showcase call agent', description: '...', color: 'violet',
 *     nodes: [{ key: 'call', type: 'voice.phone_call', operation: 'place', dx: 0, dy: 0 }, { key: 'agent', type: 'ai.agent', dx: 0, dy: 264 }],
 *     edges: [{ from: 'agent', to: 'call', kind: 'agent' }], exposed: [{ node: 'call', field: 'to' }] }
 */
export const BLOCK_PRESETS: BlockPreset[] = []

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
