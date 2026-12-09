import { attachedAgent } from '../attach'
import { CALL_EXITS, callOutcomes } from '../node-manifest/voice'
import type { WorkflowEdge, WorkflowNode } from '../types'
import { edge, subNodeAt, switchNode } from './helpers'
import type { Upgrade, UpgradeContext, Upgraded } from './index'

// Retired types of this family → their service node (WORKFLOW_N8N_NODES.md, Migration). Nodes are retyped in place, so their ids,
// their incoming connections and their sub-nodes stay. What cannot be one node becomes a few: the old Call's twelve exits become
// Phone Call plus a Switch on its status and outcome; an agent's model and memory settings become a Chat Model and a Memory under it.

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const given = (v: unknown): boolean => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0) && !(typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0)
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** The config with the given keys that hold a value; everything else is dropped. */
const only = (c: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> => Object.fromEntries(keys.filter(k => given(c[k])).map(k => [k, c[k]]))

/** A node's output in a JSONata expression: `$nodes.call1`, or with backticks when the id is not a plain name. */
const nodeRef = (id: string): string => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(id) ? `$nodes.${id}` : `$nodes.\`${id}\``)

const quoted = (list: readonly string[]): string => `[${list.map(x => JSON.stringify(x)).join(', ')}]`

const mainOut = (node: WorkflowNode, ctx: UpgradeContext, port?: string): WorkflowEdge[] => ctx.graph.edges.filter(e => e.from === node.id && (e.kind ?? 'main') === 'main' && (port === undefined || e.fromPort === port))

/** The call a sub-node hangs under, by its edge of `kind`. */
const parentOf = (node: WorkflowNode, ctx: UpgradeContext, kind: string): WorkflowNode | undefined => {
  const e = ctx.graph.edges.find(x => x.from === node.id && x.kind === kind)
  return e ? ctx.graph.nodes.find(n => n.id === e.to) : undefined
}

/** The conversation fields an older call kept on the call itself (an attached agent's own win). */
const LEGACY = ['skillId', 'instruction', 'language', 'context', 'inputs'] as const

/** The AI Agent's own config from an old agent's (or a call's) fields. */
function agentConfig(c: Record<string, unknown>, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...only(c, ['skillId', 'instruction', 'greeting', 'language', 'inputs', 'maxToolCallsPerTurn']), ...(given(c.context) ? { knowledge: c.context } : {}), ...extra }
}

// ---- calls ----

/**
 * Call (place or answer) → Phone Call or Call Flow, with one exit. The old exits (answered, no_answer, failed, or the declared
 * outcomes with ended, no_answer, voicemail, busy, failed and timeout) become a Switch after it on the status and the outcome, so
 * every branch keeps its destination. Declared outcomes become a Structured Output with an `outcome` field under the agent; an
 * older call that named its agent itself gets an AI Agent for it.
 */
const callUpgrade =
  (type: 'phone_call' | 'call_flow', config: (c: Record<string, unknown>) => Record<string, unknown>): Upgrade =>
  (node, ctx) => {
    const c = rec(node.config)
    const add: { nodes: WorkflowNode[]; edges: WorkflowEdge[] } = { nodes: [], edges: [] }
    const outcomesMode = c.exits === 'outcomes'
    const declared = outcomesMode ? callOutcomes(c) : []
    let agentId = attachedAgent(ctx.graph, node.id)?.id
    if (!agentId && given(c.skillId)) {
      agentId = ctx.newId(`${node.id}_agent`)
      add.nodes.push(subNodeAt(agentId, 'ai_agent', node, agentConfig(c), 0, 'AI Agent'))
      add.edges.push(edge(agentId, 'agent', node.id, 'agent'))
    }
    if (declared.length && agentId) {
      const id = ctx.newId(`${node.id}_output`)
      const parent = ctx.graph.nodes.find(n => n.id === agentId) ?? add.nodes.find(n => n.id === agentId) ?? node
      add.nodes.push(subNodeAt(id, 'structured_output', parent, { fields: [{ name: 'outcome', type: 'string', description: 'How the call went', values: declared }] }, 2, 'Call outcome'))
      add.edges.push(edge(id, 'output', agentId, 'output'))
    }
    const out: Upgraded = { type, config: config(c), ...(add.nodes.length ? { add } : {}) }
    if (!mainOut(node, ctx).length) return out
    const sw = ctx.newId(`${node.id}_result`)
    const ref = nodeRef(node.id)
    const exits = outcomesMode ? [...declared, ...CALL_EXITS.filter(x => !declared.includes(x))] : ['answered', 'no_answer', 'failed']
    const value = outcomesMode
      ? `{{= ${ref}.status in ["failed", "busy", "no_answer", "voicemail", "timeout"] ? ${ref}.status : (${ref}.output.outcome in ${quoted(declared)} ? ${ref}.output.outcome : "ended") }}`
      : `{{= ${ref}.status = "answered" ? "answered" : ${ref}.status = "failed" ? "failed" : "no_answer" }}`
    add.nodes.push(switchNode(sw, node, value, exits, 'Call result'))
    add.edges.push(edge(node.id, 'out', sw))
    return { ...out, ports: Object.fromEntries(exits.map(x => [x, { node: sw, port: x }])), add }
  }

const callPlace = callUpgrade('phone_call', c => ({ operation: 'place', ...only(c, ['to', 'timeoutMinutes', 'callbackWorkflowId']) }))
const callAnswer = callUpgrade('call_flow', c => ({ operation: 'answer', ...only(c, ['callId', 'timeoutMinutes']) }))

const callLast: Upgrade = node => ({ type: 'call_flow', config: { operation: 'last', ...only(rec(node.config), ['scope', 'days']) } })
const callCallback: Upgrade = node => ({ type: 'call_flow', config: { operation: 'callback', ...only(rec(node.config), ['at', 'minutes', 'maxHours', 'callingHoursOnly']) } })
const waitCallEvent: Upgrade = node => ({ type: 'call_flow', config: { operation: 'wait_event', ...only(rec(node.config), ['name', 'timeoutMinutes']) } })

// ---- the agent and what hangs under it ----

/** agent.voice → AI Agent; its model settings become a Chat Model and its workflow memory a Memory, each under it. */
const agentVoice: Upgrade = (node, ctx) => {
  const c = rec(node.config)
  // An older call kept some of these on the call itself; an attached agent's own win, so only the gaps are filled.
  const call = rec(parentOf(node, ctx, 'agent')?.config)
  const merged = { ...c }
  for (const k of LEGACY) if (!given(merged[k]) && given(call[k])) merged[k] = call[k]
  const add: { nodes: WorkflowNode[]; edges: WorkflowEdge[] } = { nodes: [], edges: [] }
  const model = text(c.model) !== 'default' ? only(c, ['model']) : {}
  const effort = text(c.effort) !== 'default' ? only(c, ['effort']) : {}
  const llm = { ...model, ...effort, ...only(c, ['maxTokens']) }
  if (Object.keys(llm).length) {
    const id = ctx.newId(`${node.id}_model`)
    add.nodes.push(subNodeAt(id, 'chat_model', node, llm, 1, 'Chat Model'))
    add.edges.push(edge(id, 'model', node.id, 'model'))
  }
  if (c.memory === 'workflow' || c.memory === 'none') {
    const id = ctx.newId(`${node.id}_memory`)
    add.nodes.push(subNodeAt(id, 'memory', node, c.memory === 'none' ? { mode: 'none' } : { mode: 'workflow', ...(given(c.memoryKey) ? { key: c.memoryKey } : {}), turns: 10 }, 3, 'Memory'))
    add.edges.push(edge(id, 'memory', node.id, 'memory'))
  }
  return { type: 'ai_agent', config: agentConfig(merged), ...(add.nodes.length ? { add } : {}) }
}

/** ai.tool_agent → AI Agent as a step; each workflow it could call becomes a Call Workflow Tool, and its memory a Memory. */
const toolAgent: Upgrade = (node, ctx) => {
  const c = rec(node.config)
  const add: { nodes: WorkflowNode[]; edges: WorkflowEdge[] } = { nodes: [], edges: [] }
  const ids = [...new Set((Array.isArray(c.tools) ? c.tools : []).map(x => text(x)).filter(Boolean))]
  ids.forEach((workflowId, i) => {
    const id = ctx.newId(`${node.id}_tool`)
    add.nodes.push(subNodeAt(id, 'workflow_tool', node, { workflowId }, i + 1, 'Call Workflow Tool'))
    add.edges.push(edge(id, 'tool', node.id, 'tool'))
  })
  if (c.remember === true || c.remember === 'true') {
    const id = ctx.newId(`${node.id}_memory`)
    add.nodes.push(subNodeAt(id, 'memory', node, { mode: 'workflow', ...only(c, ['memoryKey', 'subjectKey']), ...(given(c.rememberTurns) ? { turns: c.rememberTurns } : {}) }, 0, 'Memory'))
    add.edges.push(edge(id, 'memory', node.id, 'memory'))
  }
  // The old node's defaults were its own: the message, and five tool calls, not three.
  const config = { ...only(c, ['instruction', 'skipAiInDryRun']), message: given(c.message) ? c.message : '{{nodes.last_reply.text}}', maxToolCallsPerTurn: given(c.maxToolCalls) ? c.maxToolCalls : 5 }
  return { type: 'ai_agent', config, ports: { done: 'out' }, ...(add.nodes.length ? { add } : {}) }
}

/**
 * ai.respond wrote a message and sent it. AI Agent only writes, so a WhatsApp text node after it sends {{nodes.<id>.text}}; the
 * old "ok" exit leaves from that node, and the old "error" exit also catches a failed send.
 */
const respond: Upgrade = (node, ctx) => {
  const c = rec(node.config)
  const send = ctx.newId(`${node.id}_send`)
  const instruction = `You write one short WhatsApp message to the customer for a business. Plain text only: no links, no markdown. What it should do: ${text(c.instruction)}`
  const sendNode: WorkflowNode = { id: send, type: 'whatsapp.text', label: 'Send the reply', config: { text: `{{nodes.${node.id}.text}}` }, position: { x: node.position.x + 220, y: node.position.y } }
  const errors = mainOut(node, ctx, 'error').map(e => edge(send, 'error', e.to))
  return {
    type: 'ai_agent',
    config: { ...only(c, ['skillId']), instruction, message: 'Write the next message.', language: '{{contact.language}}', chatHistory: true },
    ports: { ok: { node: send, port: 'ok' } },
    add: { nodes: [sendNode], edges: [edge(node.id, 'out', send), ...errors] },
  }
}

// ---- hand-over, classify, extract, write, memory ----

const handover = (operation: 'agent' | 'team'): Upgrade => node => ({ type: 'agent_handover', config: { operation, ...rec(node.config) } })
/** An old step as one operation of a service node; its config carries over under the same names. */
const service = (type: string, operation: string): Upgrade => node => ({ type, config: { operation, ...rec(node.config) } })
/** A retype with the config as it is (same field names). */
const plain = (type: string): Upgrade => node => ({ type, config: rec(node.config) })

/** ai.moderate → Guardrails (pass or fail). When both the abusive and the spam exit lead somewhere, a Switch on the verdict keeps them apart. */
const moderate: Upgrade = (node, ctx) => {
  const c = rec(node.config)
  const abusive = mainOut(node, ctx, 'abusive')
  const spam = mainOut(node, ctx, 'spam')
  if (!abusive.length || !spam.length) return { type: 'guardrails', config: c, ports: { safe: 'pass', abusive: 'fail', spam: 'fail' } }
  const sw = ctx.newId(`${node.id}_verdict`)
  const cases = ['safe', 'abusive', 'spam']
  return {
    type: 'guardrails',
    config: c,
    ports: Object.fromEntries(cases.map(x => [x, { node: sw, port: x }])),
    add: { nodes: [switchNode(sw, node, `{{nodes.${node.id}.verdict}}`, cases, 'Verdict')], edges: [edge(node.id, 'pass', sw), edge(node.id, 'fail', sw)] },
  }
}

// ---- tools under an agent ----

/** A catalog tool that became an operation of Phone Call: the tool name, the filler line and the wait setting carry over. */
const phoneTool = (operation: 'end' | 'switch_language'): Upgrade => node => {
  const c = rec(node.config)
  return { type: 'phone_call', config: { operation, ...only(c, ['filler']), ...(c.runtime === 'background' ? { runtime: 'background' } : {}) } }
}

/**
 * The outcome tools stay as aliases: a node cannot move its own connection from the tool slot to the output slot, and the agent
 * reads them as before. The Structured Output the call upgrade adds is where a declared outcome now lives.
 */
const keepAlias: Upgrade = () => null

export const UPGRADES_AI_VOICE: Record<string, Upgrade> = {
  'call.place': callPlace,
  'call.answer': callAnswer,
  'call.last': callLast,
  'call.callback': callCallback,
  'wait.call_event': waitCallEvent,
  'agent.voice': agentVoice,
  'voice.stt': plain('speech_to_text'),
  'voice.tts': plain('text_to_speech'),
  'ai.agent': handover('agent'),
  'agent.team': handover('team'),
  'ai.tool_agent': toolAgent,
  'ai.respond': respond,
  'agent.router': service('text_classifier', 'route'),
  'ai.classify': service('text_classifier', 'classify'),
  'ai.decide': service('text_classifier', 'decide'),
  'ai.extract': service('information_extractor', 'extract'),
  'ai.score': service('information_extractor', 'score'),
  'ai.generate': service('llm_chain', 'write'),
  'ai.translate': service('llm_chain', 'translate'),
  'ai.answer': service('llm_chain', 'answer'),
  'ai.sentiment': plain('sentiment_analysis'),
  'ai.summarize': plain('summarize'),
  'ai.moderate': moderate,
  'memory.read': service('memory_manager', 'get'),
  'memory.write': node => {
    const { clear, ...rest } = rec(node.config)
    return { type: 'memory_manager', config: { operation: clear === true || clear === 'true' ? 'clear' : 'insert', ...rest } }
  },
  'tool.endCall': phoneTool('end'),
  'tool.switchLanguage': phoneTool('switch_language'),
  'tool.event': node => ({ type: 'call_flow', config: { operation: 'raise_event', ...only(rec(node.config), ['name', 'description', 'params']) } }),
  'tool.workflow': plain('workflow_tool'),
  'tool.markOutcome': keepAlias,
  'tool.setOutcome': keepAlias,
  'tool.logOutcome': keepAlias,
  'tool.scheduleCallback': keepAlias,
}
