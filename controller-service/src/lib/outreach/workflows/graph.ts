import { nodeSpec } from './node-manifest'
import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from './types'

// Small readers over a graph, shared by the store, the runs and the engine. Import-free.

/** The tool a node runs, when its type is a thin wrapper over a tool. */
const NODE_TOOL: Record<string, string | string[]> = {
  'whatsapp.template': 'sendWhatsAppTemplate',
  'whatsapp.text': 'sendWhatsAppText',
  'ai.respond': 'sendWhatsAppText',
  'sms.template': 'sendSms',
  'link.send': 'sendLink',
  'contact.update': 'updateLead',
  'contact.handoff': 'handOff',
  'contact.optout': 'optOut',
  'showcase.publish': 'publishSite',
  'store.payment_link': 'sendPaymentLink',
  'store.review_request': 'sendReviewLink',
  'store.track_shipment': 'trackShipment',
  'store.product_search': 'searchProducts',
  'store.product_link': 'sendProductLink',
  'store.checkout_link': 'sendCheckoutLink',
  'store.cod_confirm': 'confirmCodOrder',
  'support.ticket': 'createSupportTicket',
  'ai.answer': ['getStoreInfo', 'searchProducts'],
}

export const nodeById = (graph: WorkflowGraph): Map<string, WorkflowNode> => new Map(graph.nodes.map(n => [n.id, n]))

export const triggerNode = (graph: WorkflowGraph): WorkflowNode | null => graph.nodes.find(n => nodeSpec(n.type)?.trigger) ?? null

/** The edge leaving `nodeId` by `port`, if connected. */
export const edgeFrom = (graph: WorkflowGraph, nodeId: string, port: string): WorkflowEdge | null => graph.edges.find(e => e.from === nodeId && e.fromPort === port) ?? null

/** Every tool the graph's nodes can run: what `invokeTool` is allowed to execute for its runs. */
export function graphTools(graph: WorkflowGraph): string[] {
  const out = new Set<string>()
  for (const n of graph.nodes) {
    const t = NODE_TOOL[n.type]
    if (t) for (const name of Array.isArray(t) ? t : [t]) out.add(name)
    if (n.type === 'tool' && typeof n.config?.tool === 'string' && n.config.tool) out.add(n.config.tool)
  }
  return [...out]
}

/** The agents agent.router and agent.team list: slugs, or ids when an agent has none. */
export function graphListedAgents(graph: WorkflowGraph): string[] {
  const out = new Set<string>()
  for (const n of graph.nodes) {
    if ((n.type === 'agent.router' || n.type === 'agent.team') && Array.isArray(n.config?.agents)) {
      for (const a of n.config.agents) if (typeof a === 'string' && a.trim()) out.add(a.trim())
    }
  }
  return [...out]
}

/**
 * Every agent the graph runs: ai.agent, call.place and the optional voice of ai.respond by id, plus the lists of
 * agent.router and agent.team. Activation checks all of them.
 */
export function graphAgentIds(graph: WorkflowGraph): string[] {
  const out = new Set<string>()
  for (const n of graph.nodes) {
    if ((n.type === 'ai.agent' || n.type === 'call.place' || n.type === 'ai.respond') && typeof n.config?.skillId === 'string' && n.config.skillId.trim()) out.add(n.config.skillId.trim())
  }
  for (const a of graphListedAgents(graph)) out.add(a)
  return [...out]
}

/** Fills the manifest's defaults into the fields a node left empty. */
export function withDefaults(type: string, config: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(config ?? {}) }
  for (const f of nodeSpec(type)?.fields ?? []) {
    const v = out[f.key]
    const empty = v === undefined || v === null || v === ''
    if (empty && f.default !== undefined) out[f.key] = f.default
  }
  return out
}
