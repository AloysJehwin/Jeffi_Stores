import { diffGraphs } from './graph-diff'
import { WORKFLOW_TEMPLATES } from './templates'
import { edgeKind, isMainEdge, type WorkflowEdge, type WorkflowGraph, type WorkflowNode } from './types'

// "Take over the new version": a workflow made from a template is a copy, so the template's later changes never reach it
// by themselves. This builds a draft from the template's current version and keeps what is the workflow's own: the
// agents, workflows, templates and providers picked, the numbers, the texts people read, the step names, and the steps
// and inputs it added. The logic (exits, conditions, waits) is the new version's. Publishing stays a person's click.

/** Picked at setup or later: agents, workflows, message templates, providers, numbers. */
const OWN_CHOICES = new Set([
  'skillId', 'agentId', 'callbackWorkflowId', 'workflowId', 'listId', 'template', 'smsTemplate', 'provider', 'model', 'voice',
  'voiceEngine', 'liveModel', 'liveVoice', 'sender', 'from', 'callerId', 'to', 'credentialId', 'connectionId',
])
/** What people read. */
const OWN_TEXTS = new Set(['message', 'title', 'instruction', 'question', 'wording', 'text', 'body', 'caption', 'notes', 'prompt'])
/** An input's own words and its example (often a test number). */
const OWN_INPUT_KEYS = ['label', 'example', 'help'] as const

type Input = { name: string } & Record<string, unknown>
export interface KeptField {
  step: string
  field: string
}
export interface TakeOverSummary {
  newSteps: string[]
  changedSteps: { step: string; fields: string[] }[]
  /** Steps of the workflow's own, kept. */
  ownSteps: string[]
  /** Own steps nothing leads to any more. */
  unreached: string[]
  newInputs: string[]
  ownInputs: string[]
  keptTexts: KeptField[]
  keptChoices: KeptField[]
  linksAdded: number
  linksRemoved: number
  /** Nothing would change. */
  same: boolean
}

const stable = (v: unknown): string =>
  JSON.stringify(v ?? null, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, (x as Record<string, unknown>)[k]])) : x))
const same = (a: unknown, b: unknown) => stable(a) === stable(b)
const nameOf = (n: WorkflowNode) => n.label?.trim() || n.type
const isInputs = (v: unknown): v is Input[] => Array.isArray(v) && v.every(i => !!i && typeof i === 'object' && typeof (i as Input).name === 'string')
const portKey = (e: WorkflowEdge) => `${edgeKind(e)}\u0000${e.from}\u0000${e.fromPort}`
const edgeKey = (e: WorkflowEdge) => `${portKey(e)}\u0000${e.to}`

/** The template a workflow was made from: the one whose step ids it shares most, at least 60% of the template's and five. */
export function templateOf(graph: WorkflowGraph, templates: readonly { key: string; graph: WorkflowGraph }[] = builtGraphs()): string | null {
  const ids = new Set(graph.nodes.map(n => n.id))
  let best: { key: string; share: number } | null = null
  for (const t of templates) {
    const shared = t.graph.nodes.filter(n => ids.has(n.id)).length
    const share = t.graph.nodes.length ? shared / t.graph.nodes.length : 0
    if (shared >= 5 && share >= 0.6 && (!best || share > best.share)) best = { key: t.key, share }
  }
  return best?.key ?? null
}

let built: { key: string; graph: WorkflowGraph }[] | null = null
// Ids only matter here, and they do not depend on which agents a build is given.
function builtGraphs() {
  built ??= WORKFLOW_TEMPLATES.map(t => ({ key: t.key, graph: t.build({ showcaseAgentId: '', agents: {} }) }))
  return built
}

function mergeInputs(own: Input[], next: Input[], s: { newInputs: string[]; ownInputs: string[] }): Input[] {
  const mine = new Map(own.map(i => [i.name, i]))
  const out = next.map(i => {
    const o = mine.get(i.name)
    if (!o) {
      s.newInputs.push(String(i.label ?? i.name))
      return i
    }
    const kept: Input = { ...i }
    for (const k of OWN_INPUT_KEYS) if (o[k] !== undefined) kept[k] = o[k]
    return kept
  })
  const theirs = new Set(next.map(i => i.name))
  for (const o of own) {
    if (theirs.has(o.name)) continue
    s.ownInputs.push(String(o.label ?? o.name))
    out.push(o)
  }
  return out
}

function mergeNode(own: WorkflowNode, next: WorkflowNode, s: TakeOverSummary): WorkflowNode {
  const config: Record<string, unknown> = { ...next.config }
  const step = nameOf(own)
  const nextInputs = next.config.inputs
  for (const [k, v] of Object.entries(own.config ?? {})) {
    if (v === undefined) continue
    if (k === 'inputs' && isInputs(v) && isInputs(nextInputs)) config.inputs = mergeInputs(v, nextInputs, s)
    else if ((OWN_CHOICES.has(k) || OWN_TEXTS.has(k)) && !same(v, next.config[k])) {
      config[k] = v
      ;(OWN_TEXTS.has(k) ? s.keptTexts : s.keptChoices).push({ step, field: k })
    }
  }
  const out: WorkflowNode = { ...next, config }
  if (own.label?.trim() && own.label !== next.label) out.label = own.label
  if (own.disabled) out.disabled = true
  if (own.pinned) out.pinned = own.pinned
  return out
}

/** The template's new graph with what is the workflow's own carried over, and what that changes. */
export function takeOver(own: WorkflowGraph, next: WorkflowGraph): { graph: WorkflowGraph; summary: TakeOverSummary } {
  const s: TakeOverSummary = { newSteps: [], changedSteps: [], ownSteps: [], unreached: [], newInputs: [], ownInputs: [], keptTexts: [], keptChoices: [], linksAdded: 0, linksRemoved: 0, same: false }
  const mine = new Map(own.nodes.map(n => [n.id, n]))
  const theirs = new Set(next.nodes.map(n => n.id))
  const nodes = next.nodes.map(n => {
    const o = mine.get(n.id)
    return o && o.type === n.type ? mergeNode(o, n, s) : n
  })
  // A step of the workflow's own (or one the template no longer has) stays, as it was.
  const extra = own.nodes.filter(n => !theirs.has(n.id))
  nodes.push(...extra)
  const ids = new Set(nodes.map(n => n.id))
  const edges = [...next.edges]
  const taken = new Set(edges.filter(isMainEdge).map(portKey))
  const have = new Set(edges.map(edgeKey))
  for (const e of own.edges) {
    if (!ids.has(e.from) || !ids.has(e.to) || have.has(edgeKey(e))) continue
    // An exit the new version wires itself is the new version's.
    if (isMainEdge(e) && taken.has(portKey(e))) continue
    edges.push(e)
    have.add(edgeKey(e))
    if (isMainEdge(e)) taken.add(portKey(e))
  }
  const noteIds = new Set((own.notes ?? []).map(n => n.id))
  const graph: WorkflowGraph = {
    ...next,
    nodes,
    edges,
    ...(own.notes?.length || next.notes?.length ? { notes: [...(own.notes ?? []), ...(next.notes ?? []).filter(n => !noteIds.has(n.id))] } : {}),
    ...(own.pinData ? { pinData: own.pinData } : {}),
  }
  const reached = new Set(edges.filter(isMainEdge).map(e => e.to))
  const sub = new Set(edges.filter(e => !isMainEdge(e)).map(e => e.from))
  for (const n of extra) {
    s.ownSteps.push(nameOf(n))
    if (!reached.has(n.id) && !sub.has(n.id) && !n.type.startsWith('trigger.')) s.unreached.push(nameOf(n))
  }
  const d = diffGraphs(own, graph)
  s.newSteps = d.addedNodes.map(nameOf)
  s.changedSteps = d.changedNodes.map(c => ({ step: c.label, fields: c.changes }))
  s.linksAdded = d.addedEdges.length
  s.linksRemoved = d.removedEdges.length
  s.same = !d.addedNodes.length && !d.removedNodes.length && !d.changedNodes.length && !d.addedEdges.length && !d.removedEdges.length
  return { graph, summary: s }
}
