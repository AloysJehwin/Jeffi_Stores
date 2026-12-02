import { Bot, Clock, GitBranch, MessageSquare, Phone, Plug, Sparkles, UserCog, Zap, type LucideIcon } from 'lucide-react'
import { NODE_MANIFEST, nodePorts, nodeSpec, type FieldSpec, type NodeCategory } from '@controller/lib/outreach/workflows/node-manifest'
import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

export const CATEGORY_LABEL: Record<NodeCategory, string> = {
  trigger: 'Triggers', message: 'Messages', voice: 'Voice', wait: 'Waiting', logic: 'Logic', ai: 'AI', showcase: 'Showcase', contact: 'Contact', integration: 'Integrations',
}

export const CATEGORY_ICON: Record<NodeCategory, LucideIcon> = {
  trigger: Zap, message: MessageSquare, voice: Phone, wait: Clock, logic: GitBranch, ai: Bot, showcase: Sparkles, contact: UserCog, integration: Plug,
}

// Literal class strings so Tailwind sees them: a stripe/border colour, a soft icon tile.
export const CATEGORY_STYLE: Record<NodeCategory, { stripe: string; tile: string }> = {
  trigger: { stripe: 'border-l-emerald-500', tile: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' },
  message: { stripe: 'border-l-blue-500', tile: 'bg-blue-500/15 text-blue-700 dark:text-blue-400' },
  voice: { stripe: 'border-l-violet-500', tile: 'bg-violet-500/15 text-violet-700 dark:text-violet-400' },
  wait: { stripe: 'border-l-amber-500', tile: 'bg-amber-500/15 text-amber-700 dark:text-amber-400' },
  logic: { stripe: 'border-l-slate-500', tile: 'bg-slate-500/15 text-slate-700 dark:text-slate-300' },
  ai: { stripe: 'border-l-fuchsia-500', tile: 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-400' },
  showcase: { stripe: 'border-l-pink-500', tile: 'bg-pink-500/15 text-pink-700 dark:text-pink-400' },
  contact: { stripe: 'border-l-teal-500', tile: 'bg-teal-500/15 text-teal-700 dark:text-teal-400' },
  integration: { stripe: 'border-l-orange-500', tile: 'bg-orange-500/15 text-orange-700 dark:text-orange-400' },
}

export const GRID = 16
export const EMPTY_GRAPH: WorkflowGraph = { nodes: [], edges: [] }

export const nodeLabel = (n: Pick<WorkflowNode, 'type' | 'label'>) => n.label?.trim() || nodeSpec(n.type)?.label || n.type

/** `{{...}}` paths a text field can use: the contact, the trigger, vars and the earlier nodes' outputs. */
export const TEMPLATE_PATHS = ['{{contact.business_name}}', '{{contact.name}}', '{{contact.city}}', '{{contact.category}}', '{{trigger.data.}}', '{{vars.}}']

const isStr = (v: unknown): v is string => typeof v === 'string'
const short = (s: string, n = 34) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** One line of the node's key config for the canvas card. */
export function nodeSummary(n: WorkflowNode, names: { agents?: Record<string, string>; lists?: Record<string, string> } = {}): string {
  const c = n.config ?? {}
  const f = (k: string) => (isStr(c[k]) ? (c[k] as string) : '')
  switch (n.type) {
    case 'trigger.list': return f('listId') ? `List: ${names.lists?.[f('listId')] ?? 'selected'}` : 'Pick a list'
    case 'trigger.event': return f('event') || 'Pick an event'
    case 'whatsapp.template': return f('template') || 'Pick a template'
    case 'sms.template': return f('template') || 'Pick an SMS'
    case 'whatsapp.text': return short(f('text')) || 'Write a message'
    case 'link.send': return `${f('link') || 'preview'} link`
    case 'call.place': case 'ai.agent': return f('skillId') ? (names.agents?.[f('skillId')] ?? 'Agent selected') : 'Pick an agent'
    case 'wait.reply': return `Up to ${c.timeoutMinutes ?? '?'} min`
    case 'wait.event': return `${f('event') || 'event'} · ${c.timeoutMinutes ?? '?'} min`
    case 'delay': return `${c.minutes ?? '?'} min${c.callingHoursOnly ? ' (calling hours)' : ''}`
    case 'logic.if': return short(`${f('value')} ${f('op')} ${f('compare')}`.trim())
    case 'logic.switch': return short(f('value')) || 'Pick a value'
    case 'ai.classify': return Array.isArray(c.labels) ? short((c.labels as unknown[]).join(', ')) : ''
    case 'ai.respond': return short(f('instruction'))
    case 'end': return f('outcome') || 'done'
    case 'contact.handoff': return short(f('reason'))
    case 'tool': return f('tool') || 'Pick a tool'
    case 'http.request': return short(f('url'))
    default: return ''
  }
}

export const defaultConfig = (type: string): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const f of nodeSpec(type)?.fields ?? []) if (f.default !== undefined) out[f.key] = Array.isArray(f.default) ? [...f.default] : f.default
  return out
}

export function newNodeId(type: string, taken: Iterable<string>): string {
  const base = type.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '')
  const used = new Set(taken)
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}_${i}`
    if (!used.has(id)) return id
  }
}

export const snap = (v: number) => Math.round(v / GRID) * GRID

export function makeNode(type: string, taken: Iterable<string>, at: { x: number; y: number }): WorkflowNode {
  return { id: newNodeId(type, taken), type, config: defaultConfig(type), position: { x: snap(at.x), y: snap(at.y) } }
}

export const edgeId = (from: string, port: string, to: string) => `e_${from}_${port}_${to}`

/** Replaces any edge leaving the same port (one edge per source port), then adds this one. */
export function connectEdge(edges: WorkflowEdge[], from: string, fromPort: string, to: string): WorkflowEdge[] {
  if (from === to) return edges
  return [...edges.filter(e => !(e.from === from && e.fromPort === fromPort)), { id: edgeId(from, fromPort, to), from, fromPort, to }]
}

/** Drops edges whose source port no longer exists after a config edit (switch cases, classify labels). */
export function pruneEdges(graph: WorkflowGraph): WorkflowGraph {
  const ports = new Map(graph.nodes.map(n => [n.id, new Set(nodePorts(n))]))
  const edges = graph.edges.filter(e => ports.get(e.from)?.has(e.fromPort) && ports.has(e.to))
  return edges.length === graph.edges.length ? graph : { ...graph, edges }
}

export function removeNode(graph: WorkflowGraph, id: string): WorkflowGraph {
  return { nodes: graph.nodes.filter(n => n.id !== id), edges: graph.edges.filter(e => e.from !== id && e.to !== id) }
}

export const isTrigger = (n: Pick<WorkflowNode, 'type'>) => !!nodeSpec(n.type)?.trigger

export const triggerOf = (g: WorkflowGraph | null | undefined) => g?.nodes.find(isTrigger)

export const TRIGGER_NAME: Record<string, string> = {
  'trigger.manual': 'Manual', 'trigger.list': 'List', 'trigger.event': 'Store event', 'trigger.webhook': 'Webhook',
}

export const paletteEntries = () => Object.entries(NODE_MANIFEST).map(([type, spec]) => ({ type, ...spec }))
export type { FieldSpec }
