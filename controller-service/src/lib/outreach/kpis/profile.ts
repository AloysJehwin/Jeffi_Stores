// What a workflow is made of, read from its graph: the channels its steps use, whether it waits, and its steps in the
// order a run meets them. A workflow's KPI page shows only the numbers its own steps produce.

import { nodeSpec } from '../workflows/node-manifest'
import { isMainEdge, type WorkflowGraph, type WorkflowNode } from '../workflows/types'

export type StepKind = 'call' | 'whatsapp' | 'sms' | 'email' | 'showcase' | 'other'

/** The step that asks on WhatsApp and waits (nodes/ask.ts): it leaves by answered, no_answer, stopped or failed. */
export const ASK_STEP = 'whatsapp.ask'

const CALL_TYPES = new Set(['agent.voice', 'trigger.call', 'wait.call_event', 'phone_call', 'call_flow'])
// message.send tries WhatsApp first, and upgrades to it.
const WHATSAPP_TYPES = new Set(['whatsapp', 'link.send', 'message.send'])
const EMAIL_TYPES = new Set(['email.send', 'gmail.send', 'gmail.reply', 'send_email', 'google.gmail', 'core.emailSend'])
// Nodes that only route or reshape the run: kept out of the step funnel.
const PLUMBING = new Set(['flow.noop', 'flow.merge', 'flow.split', 'flow.parallel', 'flow.loop', 'flow.for_each_run', 'flow.dedupe', 'core.compression'])

/** The channel a step works through, by its node type. */
export function stepKind(type: string): StepKind {
  if (type.startsWith('call.') || CALL_TYPES.has(type)) return 'call'
  if (type.startsWith('whatsapp.') || WHATSAPP_TYPES.has(type)) return 'whatsapp'
  if (type === 'sms' || type.startsWith('sms.')) return 'sms'
  if (EMAIL_TYPES.has(type)) return 'email'
  if (type === 'showcase' || type.startsWith('showcase.')) return 'showcase'
  return 'other'
}

export interface WorkflowProfile {
  calls: boolean
  whatsapp: boolean
  sms: boolean
  email: boolean
  showcase: boolean
  waits: boolean
}

type Graph = Pick<WorkflowGraph, 'nodes' | 'edges'>

const listOf = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : [])

/** The channels the workflow's enabled nodes use, and whether one of them parks the run. */
export function profileOf(graph: Graph | null): WorkflowProfile {
  const kinds = new Set<StepKind>()
  let waits = false
  for (const n of listOf(graph?.nodes)) {
    if (n.disabled) continue
    kinds.add(stepKind(n.type))
    if (nodeSpec(n.type)?.waits) waits = true
  }
  return { calls: kinds.has('call'), whatsapp: kinds.has('whatsapp'), sms: kinds.has('sms'), email: kinds.has('email'), showcase: kinds.has('showcase'), waits }
}

/** A step of the funnel: not a sub-node (model, memory, tool), nor one that only moves data or picks a path. */
export function isRealStep(type: string): boolean {
  const spec = nodeSpec(type)
  if (!spec) return true
  if (spec.subNode) return false
  return spec.category !== 'data' && spec.category !== 'logic' && !PLUMBING.has(type)
}

const place = (n: WorkflowNode) => [n.position?.x ?? 0, n.position?.y ?? 0]
const byPlace = (a: WorkflowNode, b: WorkflowNode) => place(a)[0] - place(b)[0] || place(a)[1] - place(b)[1]
const isTrigger = (n: WorkflowNode) => !!nodeSpec(n.type)?.trigger

/**
 * The graph's run steps in the order a run meets them: breadth first along main edges from the trigger, then from any
 * other node nothing leads to, then what is left (a loop with no way in) by place. Sub-nodes are no steps.
 */
export function orderedSteps(graph: Graph | null): WorkflowNode[] {
  const edges = listOf(graph?.edges)
  const attached = new Set(edges.filter(e => !isMainEdge(e)).map(e => e.from))
  const nodes = listOf(graph?.nodes).filter(n => !attached.has(n.id) && !nodeSpec(n.type)?.subNode)
  const byId = new Map(nodes.map(n => [n.id, n]))
  const next = new Map<string, WorkflowNode[]>()
  const entered = new Set<string>()
  for (const e of edges) {
    const to = byId.get(e.to)
    if (!isMainEdge(e) || !byId.has(e.from) || !to || e.from === e.to) continue
    next.set(e.from, [...(next.get(e.from) ?? []), to])
    entered.add(e.to)
  }
  const roots = nodes.filter(n => isTrigger(n) || !entered.has(n.id)).sort((a, b) => Number(isTrigger(b)) - Number(isTrigger(a)) || byPlace(a, b))
  const seen = new Set<string>()
  const out: WorkflowNode[] = []
  for (const root of [...roots, ...[...nodes].sort(byPlace)]) {
    const queue = [root]
    while (queue.length) {
      const n = queue.shift()!
      if (seen.has(n.id)) continue
      seen.add(n.id)
      out.push(n)
      queue.push(...[...(next.get(n.id) ?? [])].sort(byPlace))
    }
  }
  return out
}
