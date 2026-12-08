import { aiChat } from '@/lib/shared/ai-client'
import { outreachPool } from '../db'
import { asData, DATA_RULE } from './nodes/ai-util'
import { BUILDERS } from './builders'
import { NODE_MANIFEST, nodePorts } from './node-manifest'
import { applyOps, diffGraphs, type AssistantDiff, type OpResult, type RejectedOp } from './assistant-ops'
import { WorkflowError } from './store'
import { validateGraph } from './validate'
import type { GraphIssue, GraphValidation, WorkflowGraph, WorkflowNode } from './types'

// "Ask AI" in the workflow editor: a plain-language requirement becomes a list of edits to the graph, which the editor
// shows as a diff. Nothing here saves anything.

export interface AssistantOptions {
  agents?: { id: string; slug?: string; title: string }[]
  lists?: { id: string; name: string }[]
  workflows?: { id: string; name: string }[]
  whatsappTemplates?: { slug: string; name: string }[]
  smsTemplates?: { slug: string; name: string }[]
  tools?: { name: string }[]
}

export interface AssistantTurn {
  request: string
  summary: string
}

export interface ProposeInput {
  graph: WorkflowGraph
  request: string
  selectedNodeId?: string | null
  history?: AssistantTurn[]
  options?: AssistantOptions
  recentErrors?: string[]
}

export interface Proposal {
  answer: string | null
  summary: string
  ops: unknown[]
  applied: OpResult[]
  rejected: RejectedOp[]
  graph: WorkflowGraph
  validation: GraphValidation
  diff: AssistantDiff
}

const MAX_HISTORY = 6
const MAX_OPS = 60
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)

/** The last failed step errors of a workflow's runs, newest first, for the "use recent run errors" option. */
export async function recentStepErrors(workflowId: string, limit = 5): Promise<string[]> {
  const r = await outreachPool().query(
    `SELECT s.node_id, s.node_type, s.error FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id
      WHERE r.workflow_id = $1 AND s.status = 'error' AND s.error IS NOT NULL ORDER BY s.started_at DESC LIMIT $2`,
    [workflowId, limit]
  )
  return r.rows.map((x: { node_id: string; node_type: string; error: string }) => `${x.node_id} (${x.node_type}): ${clip(String(x.error), 300)}`)
}

function catalog(): string {
  return Object.entries(NODE_MANIFEST)
    .map(([type, s]) => {
      const ports = typeof s.ports === 'function' ? 'by config' : s.ports.join('|')
      const fields = s.fields.map(f => `${f.key}:${f.kind}${f.required ? '*' : ''}${f.options ? `[${f.options.map(o => o.value).join('|')}]` : ''}`).join(', ')
      const flags = [s.trigger && 'trigger', s.subNode && `subNode:${s.subNode}`, s.slots && `slots:${Object.keys(s.slots).join('/')}`].filter(Boolean).join(' ')
      return `${type} [${s.category}] ${clip(s.description, 110)} | fields: ${fields || '-'} | exits: ${ports}${flags ? ` | ${flags}` : ''}`
    })
    .join('\n')
}

const slim = (v: unknown): unknown => (typeof v === 'string' ? clip(v, 600) : Array.isArray(v) ? v.map(slim) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, slim(x)])) : v)

const nodeJson = (n: WorkflowNode) => ({ id: n.id, type: n.type, label: n.label, config: slim(n.config), settings: n.settings, disabled: n.disabled || undefined, exits: nodePorts(n) })

function optionsText(o?: AssistantOptions): string {
  if (!o) return ''
  const rows: string[] = []
  if (o.agents?.length) rows.push(`Agents (use the slug or id): ${o.agents.map(a => `${a.slug ?? a.id} "${a.title}" id=${a.id}`).join('; ')}`)
  if (o.lists?.length) rows.push(`Lists: ${o.lists.map(l => `${l.id} "${l.name}"`).join('; ')}`)
  if (o.workflows?.length) rows.push(`Other workflows: ${o.workflows.map(w => `${w.id} "${w.name}"`).join('; ')}`)
  if (o.whatsappTemplates?.length) rows.push(`WhatsApp templates (slugs): ${o.whatsappTemplates.map(t => t.slug).join(', ')}`)
  if (o.smsTemplates?.length) rows.push(`SMS templates (slugs): ${o.smsTemplates.map(t => t.slug).join(', ')}`)
  if (o.tools?.length) rows.push(`Tools (names): ${o.tools.map(t => t.name).join(', ')}`)
  return rows.join('\n')
}

const issueText = (i: GraphIssue) => `${i.nodeId ?? 'workflow'}${i.field ? `.${i.field}` : ''}: ${i.message}`

const SYSTEM = `You edit an n8n-style workflow in the Jeffi Stores workflow editor. A workflow is a graph of typed nodes joined by edges; a main edge leaves one exit (port) of a node and enters the next node. Sub-nodes attach to a parent by an edge whose kind is the sub-node's kind ("agent", "tool", "stt" or "tts") and whose port is that kind. A call (call.place, call.answer) is telephony only: the AI Agent (agent.voice) attached to it does the talking (agent, prompt, model, memory, context), Speech-to-text (voice.stt) and Text-to-speech (voice.tts) attached to it pick the speech engines, and tools attach to the agent. A builder is a box drawn around nodes that make one thing; it is layout only and runs as its nodes.

Rules:
- Use only node types from the catalog and only the config keys listed as fields; set select fields to one of their options.
- Keep unrelated nodes untouched and prefer the smallest change that meets the request.
- Scope is the selected node unless the request asks for the workflow.
- When the request is a question, return no ops and put the answer in "answer".
- Ids of agents, lists, templates and tools must come from the lists given; never invent them.
- A workflow has exactly one trigger. A main edge uses one of the source node's exits.
- Text values may use templates the way the existing nodes do: {{input.<field>}}, {{trigger.<path>}}, {{vars.<name>}}, {{nodes.<nodeId>.<field>}}, {{secrets.<NAME>}}; only refer to nodes that run before this one.
- ${DATA_RULE}

Reply with one JSON object and nothing else; start the reply with {:
{"answer": string (optional), "summary": string (what you changed, one or two sentences), "ops": Op[]}
Op is one of:
{"op":"updateNode","id":string,"label"?:string,"config"?:object (merged into the node's config; a null value deletes the key),"settings"?:object|null}
{"op":"addNode","id"?:string,"type":string,"label"?:string,"config"?:object,"after"?:{"from":string,"port":string} (inserts after that exit),"attachTo"?:{"node":string,"kind":"agent"|"tool"|"stt"|"tts"} (for sub-nodes)}
{"op":"removeNode","id":string}
{"op":"connect","from":string,"port":string,"to":string,"kind"?:"main"|"agent"|"tool"|"stt"|"tts"}
{"op":"disconnect","from":string,"port":string,"to":string}
{"op":"addBuilder","builder":string (one of the builders listed),"after"?:{"from":string,"port":string}} (adds the builder's nodes, attached, in one box; then updateNode them by the ids the summary names)
{"op":"group","nodes":string[],"label"?:string,"description"?:string} (puts the nodes, with what is attached to them, in one builder)
{"op":"ungroup","group":string}`

function buildUser(i: ProposeInput, validation: GraphValidation): string {
  const sel = i.selectedNodeId ? i.graph.nodes.find(n => n.id === i.selectedNodeId) : undefined
  const parts = [
    `Node catalog (type [category] description | fields (key:kind, * required) | exits):\n${catalog()}`,
    `Builders (for addBuilder):\n${Object.entries(BUILDERS).map(([k, b]) => `${k}: ${b.description} Parts: ${b.parts.map(p => p.type).join(', ')}`).join('\n')}`,
    optionsText(i.options),
    `Current graph:\n${JSON.stringify({ nodes: i.graph.nodes.map(nodeJson), edges: i.graph.edges.map(e => ({ from: e.from, port: e.fromPort, to: e.to, ...(e.kind && e.kind !== 'main' ? { kind: e.kind } : {}) })), ...(i.graph.groups?.length ? { builders: i.graph.groups } : {}) })}`,
    sel ? `Selected node: ${JSON.stringify(nodeJson(sel))}` : 'No node is selected.',
    `Current validation issues:\n${[...validation.errors, ...validation.warnings].map(issueText).slice(0, 30).join('\n') || 'none'}`,
  ]
  if (i.recentErrors?.length) parts.push(`Recent failed steps of this workflow:\n${i.recentErrors.join('\n')}`)
  const hist = (i.history ?? []).slice(-MAX_HISTORY)
  if (hist.length) parts.push(`Earlier in this conversation:\n${hist.map(h => `${asData(clip(h.request, 600), 'earlier_request')}\nYou answered: ${clip(h.summary, 400)}`).join('\n')}`)
  parts.push(`The requirement:\n${asData(i.request, 'request')}`)
  return parts.filter(Boolean).join('\n\n')
}

interface Parsed {
  answer: string | null
  summary: string
  ops: unknown[]
}

const UNUSABLE = 'The assistant did not return a usable answer. Try rephrasing the request.'

/** The JSON object in the reply; a model may think aloud first, and its prose can hold braces ({{templates}}). */
function extract(raw: string): Record<string, unknown> | null {
  const s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const b = s.lastIndexOf('}')
  for (let i = s.indexOf('{'); i >= 0 && i < b; i = s.indexOf('{', i + 1)) {
    try {
      const j = JSON.parse(s.slice(i, b + 1))
      if (j && typeof j === 'object' && !Array.isArray(j)) return j as Record<string, unknown>
    } catch {}
  }
  return null
}

function parse(raw: string): Parsed {
  const j = extract(raw ?? '')
  if (!j) {
    console.warn(`[workflow-assistant] unparsable answer (${(raw ?? '').length} chars): ${(raw ?? '').slice(0, 200)} … ${(raw ?? '').slice(-200)}`)
    throw new WorkflowError(UNUSABLE, 502)
  }
  const o = j
  const ops = Array.isArray(o.ops) ? o.ops.slice(0, MAX_OPS) : []
  const answer = typeof o.answer === 'string' && o.answer.trim() ? o.answer.trim() : null
  const summary = typeof o.summary === 'string' ? o.summary.trim() : ''
  return { answer, summary, ops }
}

async function chat(messages: { role: 'system' | 'user' | 'assistant'; content: string }[]): Promise<string> {
  try {
    const r = await aiChat({ feature: 'outreach_workflow', cacheNamespace: 'platform', modelHint: 'agent', jsonMode: true, temperature: 0, maxTokens: 6000, messages })
    return (r.content ?? '').trim()
  } catch (e) {
    throw new WorkflowError(`The AI assistant could not be reached: ${e instanceof Error ? e.message : 'unknown error'}`, 502)
  }
}

const key = (i: GraphIssue) => `${i.nodeId ?? ''}\u0000${i.field ?? ''}\u0000${i.message}`

export async function proposeEdit(input: ProposeInput): Promise<Proposal> {
  const toolNames = input.options?.tools?.map(t => t.name)
  const check = (g: WorkflowGraph) => validateGraph(g, toolNames ? { toolNames } : {})
  const before = check(input.graph)
  const known = new Set(before.errors.map(key))
  const user = buildUser(input, before)
  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: user },
  ]
  const raw = await chat(messages)
  let parsed = parse(raw)
  const agents = Object.fromEntries((input.options?.agents ?? []).flatMap(a => (a.slug ? [[a.slug, a.id]] : [])))
  let result = applyOps(input.graph, parsed.ops, { agents })
  let validation = check(result.graph)

  const fresh = validation.errors.filter(e => !known.has(key(e)))
  if (parsed.ops.length && fresh.length) {
    // One repair round: the model sees what its edit broke and answers again from the original graph.
    try {
      const again = parse(
        await chat([
          ...messages,
          { role: 'assistant', content: raw },
          { role: 'user', content: `Applied, your edit leaves these validation errors that the workflow did not have before:\n${fresh.map(issueText).slice(0, 20).join('\n')}\nReturn the full corrected JSON object. It is applied to the original graph, not on top of your last answer.` },
        ])
      )
      const r2 = applyOps(input.graph, again.ops, { agents })
      parsed = again
      result = r2
      validation = check(r2.graph)
    } catch {
      // keep the first proposal
    }
  }

  return { answer: parsed.answer, summary: parsed.summary, ops: parsed.ops, applied: result.applied, rejected: result.rejected, graph: result.graph, validation, diff: diffGraphs(input.graph, result.graph) }
}
