import { attachedAgent } from '../attach'
import type { CheckFn, NodeHooks } from '../library/contract'
import { outputFields, TOOL_NAME } from '../node-manifest/attach'
import { isMainEdge, type WorkflowGraph, type WorkflowNode } from '../types'

// The per-type library rows of this family (WORKFLOW_N8N_NODES.md): hooks, checks and the canvas summary. Browser-safe, like the
// library tables they join. library/hooks.ts and library/checks.ts spread AI_VOICE_HOOKS and AI_VOICE_CHECKS; nodeSummary calls
// aiVoiceSummary first. (The dry-run rows are in ai-voice-dry.ts: they need server code.)

export const AI_VOICE_HOOKS: Record<string, NodeHooks> = {
  phone_call: { agentFields: ['skillId'], agent: true, dryWait: { event: 'call.ended', matchKey: 'callId', minutes: 60 } },
  call_flow: { agentFields: ['skillId'], testAlone: false },
  ai_agent: { agentFields: ['skillId'], ai: true },
  agent_handover: { agentFields: ['skillId', 'agents'], agent: true, dryWait: { event: 'agent.finished', matchKey: 'jobId', minutes: 4320 } },
  llm_chain: { tool: ['getStoreInfo', 'searchProducts'], ai: true },
  text_classifier: { agentFields: ['agents'], ai: true },
  information_extractor: { ai: true },
  sentiment_analysis: { ai: true },
  summarize: { ai: true },
  guardrails: { ai: true },
  // Insert and Clear change what is remembered, so a dry run only says so (Get messages is read-only but shares the row).
  memory_manager: { sideEffect: true },
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map(x => x.trim()).filter(Boolean) : [])
const hasTemplate = (v: unknown) => typeof v === 'string' && /\{\{/.test(v)
const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/

type Out = ReturnType<CheckFn>

/** A step with a main connection leaving it (the AI Agent also hangs under a call, where it has none). */
const runsAsStep = (n: WorkflowNode, graph: WorkflowGraph): boolean => graph.edges.some(e => e.from === n.id && isMainEdge(e))

/** A call needs an agent to talk as: its own skillId (older calls kept it on the call itself) or the one on its AI Agent. */
const needsAgent: CheckFn = (n, graph) => {
  if (text(n.config?.skillId)) return []
  const agent = attachedAgent(graph, n.id)
  if (!agent) return [{ level: 'error', message: 'Attach an AI Agent to this call' }]
  if (!text(agent.config?.skillId)) return [{ level: 'error', message: 'Pick the agent on the AI Agent of this call' }]
  return []
}

/** Phone Call: Place call needs an agent; End call and Switch language are the agent's tools and need nothing. */
const phoneCall: CheckFn = (n, graph) => ((text(n.config?.operation) || 'place') === 'place' ? needsAgent(n, graph) : [])

/** Call Flow: Answer call needs the same; an event wait or raise is checked against the other. */
const callFlow: CheckFn = (n, graph) => {
  const op = text(n.config?.operation) || 'answer'
  const name = text(n.config?.name)
  const out: Out = []
  if (op === 'answer') return needsAgent(n, graph)
  const raises = graph.nodes.filter(t => !t.disabled && ((t.type === 'call_flow' && t.config?.operation === 'raise_event') || t.type === 'tool.event')).map(t => text(t.config?.name))
  if (op === 'raise_event') {
    if (!name) out.push({ level: 'error', field: 'name', message: 'Name the event' })
    else if (!hasTemplate(name) && !TOOL_NAME.test(name)) out.push({ level: 'error', field: 'name', message: 'An event name uses letters, numbers and _, starting with a lowercase letter' })
    const heard = graph.nodes.some(w => !w.disabled && ((w.type === 'call_flow' && w.config?.operation === 'wait_event') || w.type === 'wait.call_event') && (!text(w.config?.name) || text(w.config?.name) === name || hasTemplate(w.config?.name)))
    if (name && !heard) out.push({ level: 'warning', field: 'name', message: `Nothing waits for "${name}": add a Call Flow "Wait for a call event"` })
  }
  if (op === 'wait_event' && !hasTemplate(name)) {
    if (!raises.length) out.push({ level: 'warning', message: 'No call in this workflow can raise an event: attach a Call Flow "Raise a call event" tool to its AI Agent' })
    else if (name && !raises.includes(name)) out.push({ level: 'warning', field: 'name', message: `No "Raise a call event" tool here is called "${name}"` })
  }
  return out
}

/** AI Agent as a step needs its message; as a call's agent the call checks the rest. */
const aiAgent: CheckFn = (n, graph) => {
  const out: Out = []
  if (runsAsStep(n, graph) && !text(n.config?.message)) out.push({ level: 'error', field: 'message', message: 'Say what the agent should answer' })
  const cap = n.config?.maxToolCallsPerTurn
  if (cap !== undefined && cap !== '' && (!Number.isFinite(Number(cap)) || Number(cap) < 0 || Number(cap) > 10)) out.push({ level: 'error', field: 'maxToolCallsPerTurn', message: 'Tool calls per turn is 0 to 10' })
  return out
}

/** Structured Output: every row needs a valid, unique name; a choice may not repeat a value. */
const structuredOutput: CheckFn = n => {
  const out: Out = []
  const raw = Array.isArray(n.config?.fields) ? (n.config.fields as unknown[]) : []
  const kept = outputFields(raw)
  if (!kept.length) out.push({ level: 'error', field: 'fields', message: 'Add at least one field' })
  else if (kept.length < raw.length) out.push({ level: 'warning', field: 'fields', message: 'Some fields have no usable name (letters, numbers and _, starting with a letter) or repeat another and are left out' })
  return out
}

const classifier: CheckFn = n => {
  const op = text(n.config?.operation) || 'classify'
  const out: Out = []
  if (op === 'classify') {
    const labels = list(n.config?.labels)
    if (!labels.length) out.push({ level: 'error', field: 'labels', message: 'Add at least one label' })
    const seen = new Set<string>()
    for (const l of labels) {
      if (seen.has(l)) out.push({ level: 'error', field: 'labels', message: `"${l}" is listed twice` })
      seen.add(l)
    }
  }
  if (op === 'route') {
    const agents = list(n.config?.agents)
    if (agents.length > 8) out.push({ level: 'error', field: 'agents', message: 'A supervisor picks from up to 8 agents' })
    if (agents.length === 1) out.push({ level: 'warning', field: 'agents', message: 'One agent leaves nothing to choose; use an AI Agent' })
  }
  return out
}

const extractor: CheckFn = n => {
  const op = text(n.config?.operation) || 'extract'
  const out: Out = []
  if (op === 'extract') {
    const f = list(n.config?.fields)
    if (f.some(x => !VAR_NAME.test(x))) out.push({ level: 'error', field: 'fields', message: 'Field names use letters, numbers and underscores, like order_number' })
    if (f.length > 12) out.push({ level: 'error', field: 'fields', message: 'Extract up to 12 fields' })
    if (new Set(f).size < f.length) out.push({ level: 'error', field: 'fields', message: 'A field is listed twice' })
  }
  if (op === 'score') {
    const c = n.config ?? {}
    const hot = c.hot === undefined || c.hot === '' ? 70 : Number(c.hot)
    const warm = c.warm === undefined || c.warm === '' ? 40 : Number(c.warm)
    if (!Number.isFinite(hot) || hot < 0 || hot > 100) out.push({ level: 'error', field: 'hot', message: 'Hot from is 0 to 100' })
    else if (!Number.isFinite(warm) || warm < 0 || warm > 100) out.push({ level: 'error', field: 'warm', message: 'Warm from is 0 to 100' })
    else if (warm >= hot) out.push({ level: 'error', field: 'warm', message: 'Warm must start below hot' })
    if (text(c.name) && !VAR_NAME.test(text(c.name))) out.push({ level: 'error', field: 'name', message: 'Use letters, numbers and underscores' })
  }
  return out
}

const chain: CheckFn = n => {
  const m = n.config?.minConfidence
  if ((text(n.config?.operation) || 'write') === 'answer' && m !== undefined && m !== '' && (!Number.isFinite(Number(m)) || Number(m) < 0 || Number(m) > 100)) return [{ level: 'error', field: 'minConfidence', message: 'Confidence is 0 to 100' }]
  return []
}

const handover: CheckFn = n => {
  if (text(n.config?.operation) !== 'team') return []
  const a = list(n.config?.agents)
  const out: Out = []
  if (a.length > 5) out.push({ level: 'error', field: 'agents', message: 'A team has up to 5 agents' })
  if (a.length === 1) out.push({ level: 'warning', field: 'agents', message: 'A team of one: hand over to one agent instead' })
  return out
}

export const AI_VOICE_CHECKS: Record<string, CheckFn> = {
  phone_call: phoneCall,
  call_flow: callFlow,
  ai_agent: aiAgent,
  structured_output: structuredOutput,
  text_classifier: classifier,
  information_extractor: extractor,
  llm_chain: chain,
  agent_handover: handover,
}

const short = (s: string, n = 34) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** The one line of key config on the canvas card for this family's types; null for any other type. */
export function aiVoiceSummary(n: WorkflowNode, names: { agents?: Record<string, string>; workflows?: Record<string, string> } = {}): string | null {
  const c = n.config ?? {}
  const f = (k: string) => text(c[k])
  const op = f('operation')
  const agent = (id: string) => (id ? (names.agents?.[id] ?? 'Agent selected') : '')
  switch (n.type) {
    case 'phone_call': return op === 'end' ? 'End the call' : op === 'switch_language' ? 'Switch language' : f('to') ? `Call ${short(f('to'), 20)}` : "Call the run's phone"
    case 'call_flow': {
      if (op === 'last') return 'Last call of the contact'
      if (op === 'wait_event') return f('name') ? `Wait for ${short(f('name'), 24)}` : 'Wait for a call event'
      if (op === 'callback') return 'Wait to call back'
      if (op === 'raise_event') return f('name') ? `Raise ${short(f('name'), 24)}` : 'Raise a call event'
      return 'Answer the call'
    }
    case 'ai_agent': return agent(f('skillId')) || short(f('instruction')) || 'Write instructions'
    case 'agent_handover': return op === 'team' ? (list(c.agents).length ? short(list(c.agents).join(', ')) : 'Pick agents') : f('skillId') ? agent(f('skillId')) : 'Pick an agent'
    case 'llm_chain': return op === 'translate' ? f('language') : op === 'answer' ? short(f('question')) : short(f('prompt'))
    case 'text_classifier': return op === 'decide' ? short(f('question')) || 'Ask a question' : op === 'route' ? (list(c.agents).length ? short(list(c.agents).join(', ')) : 'Pick agents') : short(list(c.labels).join(', '))
    case 'information_extractor': return op === 'score' ? short(f('rubric')) || 'Write a rubric' : short(list(c.fields).join(', '))
    case 'sentiment_analysis': case 'summarize': case 'guardrails': return short(f('text'))
    case 'memory_manager': return op === 'insert' ? short(f('text')) : op === 'clear' ? 'Clear memory' : 'Get messages'
    case 'memory': return f('mode') === 'none' ? 'Starts fresh every call' : f('key') ? `Memory: ${short(f('key'), 24)}` : 'Remembers across runs'
    case 'chat_model': return [f('model') && f('model') !== 'default' ? f('model') : '', f('effort') && f('effort') !== 'default' ? f('effort') : ''].filter(Boolean).join(' · ') || 'Default model'
    case 'structured_output': return short(outputFields(c.fields).map(x => x.name).join(', ')) || 'Add fields'
    case 'speech_to_text': case 'text_to_speech': {
      const parts = [f('provider') !== 'auto' ? f('provider') : '', f('voice'), f('model'), f('language')].filter(Boolean)
      return parts.length ? short(parts.join(' · ')) : 'Providers setting'
    }
    case 'workflow_tool': return f('name') || (f('workflowId') ? (names.workflows?.[f('workflowId')] ?? 'Workflow selected') : 'Pick a workflow')
    default: return null
  }
}
