import type { AgentAttachment, AgentLlm, CallSpeech, CustomToolSpec, ToolMeta } from '../agent/types'
import { nodeSpec, toolable } from './node-manifest'
import { nodeToolSpec } from './node-tool-spec'
import { AGENT_MODELS, SPEECH_ENGINES, SYNC_ONLY_TOOLS } from './node-manifest/attach'
import { googleToolSpec, isGoogleTool } from './node-manifest/google'
import { callOutcomes } from './node-manifest/voice'
import { withDefaults } from './graph'
import { edgeKind, type EdgeKind, type WorkflowGraph, type WorkflowNode } from './types'

// The AI Agent, tools and speech engines attached to a call node (docs/plans/WORKFLOW_BUILDER_NODES.md). Light: validate.ts imports this,
// so nothing here reaches the tool handlers or the store at load time.

/** The sub-nodes of `kind` attached to `parentId`, in graph order. */
export function subNodes(graph: WorkflowGraph, parentId: string, kind: Exclude<EdgeKind, 'main'>): WorkflowNode[] {
  const ids = new Set(graph.edges.filter(e => edgeKind(e) === kind && e.to === parentId).map(e => e.from))
  return graph.nodes.filter(n => {
    if (!ids.has(n.id)) return false
    const spec = nodeSpec(n.type)
    // Any usableAsTool node hangs as a tool too (n8n: a service node used as a tool).
    return spec?.subNode === kind || (kind === 'tool' && !!spec && toolable(spec, n.config ?? {}))
  })
}

/** The agent.voice attached to a call, if any. */
export const attachedAgent = (graph: WorkflowGraph, callNodeId: string): WorkflowNode | null => subNodes(graph, callNodeId, 'agent')[0] ?? null

/** A sub-node's config as the run sees it: defaults filled, {{templates}} rendered with the run's scope. */
export type RenderSubNode = (node: WorkflowNode, config: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>

/** What a tool.workflow needs from the workflow it runs; null when that workflow cannot be called as a tool. */
export interface CallableWorkflow {
  slug: string
  description: string
  inputSchema: Record<string, unknown>
}
export interface CompileDeps {
  /** Loads a tool.workflow's target (attach-workflow.ts on the server); without it tool.workflow sub-nodes are skipped. Kept out of this file so the editor bundle never pulls in the store. */
  workflow?: (workflowId: string) => Promise<CallableWorkflow | null>
}

const text = (v: unknown, max = 2000): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** The model-filled parameters of a tool.http: every name is a string the model must give. */
export function paramsSchema(params: unknown): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(record(params))) {
    const name = k.trim()
    if (!name) continue
    properties[name] = { type: 'string', description: text(v, 200) || name }
  }
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false }
}

const EFFORTS = ['low', 'medium', 'high'] as const
const STT_MODES = new Set(['transcribe', 'translate', 'verbatim', 'translit', 'codemix'])

const given = (v: unknown): boolean => v !== undefined && v !== null && v !== ''

/** The agent's model settings; 'default' and empty leave voice-service's own. */
export function llmOf(c: Record<string, unknown>): AgentLlm {
  const out: AgentLlm = {}
  if ((AGENT_MODELS as readonly string[]).includes(String(c.model))) out.model = String(c.model)
  if ((EFFORTS as readonly unknown[]).includes(c.effort)) out.effort = c.effort as AgentLlm['effort']
  const t = Number(c.maxTokens)
  if (given(c.maxTokens) && Number.isFinite(t) && t > 0) out.maxTokens = Math.min(1000, Math.max(100, Math.round(t)))
  return out
}

const engineOf = (v: unknown) => ((SPEECH_ENGINES as readonly unknown[]).includes(v) ? { provider: String(v) } : {})
const set = <K extends string>(key: K, v: string) => (v ? ({ [key]: v } as Record<K, string>) : {})

/** The speech engines picked under a call (voice.stt, voice.tts), or null when neither sets anything. */
export async function compileCallSpeech(graph: WorkflowGraph, callNodeId: string, render: RenderSubNode): Promise<CallSpeech | null> {
  const out: CallSpeech = {}
  const stt = subNodes(graph, callNodeId, 'stt').find(n => !n.disabled)
  if (stt) {
    const c = await render(stt, withDefaults(stt.type, stt.config))
    const s = { ...engineOf(c.provider), ...set('language', text(c.language, 10)), ...set('model', text(c.model, 40)), ...(STT_MODES.has(String(c.mode)) ? { mode: String(c.mode) } : {}) }
    if (Object.keys(s).length) out.stt = s
  }
  const tts = subNodes(graph, callNodeId, 'tts').find(n => !n.disabled)
  if (tts) {
    const c = await render(tts, withDefaults(tts.type, tts.config))
    const speed = Number(c.speed)
    const s = {
      ...engineOf(c.provider), ...set('voice', text(c.voice, 60)), ...set('language', text(c.language, 10)), ...set('model', text(c.model, 40)),
      ...(given(c.speed) && Number.isFinite(speed) && speed > 0 ? { speed: Math.min(2, Math.max(0.5, speed)) } : {}),
    }
    if (Object.keys(s).length) out.tts = s
  }
  return out.stt || out.tts ? out : null
}

const metaOf = (c: Record<string, unknown>): ToolMeta => {
  const meta: ToolMeta = {}
  const filler = text(c.filler, 200)
  if (filler) meta.filler = filler
  const t = Number(c.timeoutSeconds)
  if (Number.isFinite(t) && t > 0) meta.timeoutS = Math.min(t, 120)
  // Waiting is the default; only the async opt-out travels.
  if (c.cancelOnInterrupt === false) meta.cancelOnInterrupt = false
  if (c.runtime === 'background') meta.background = true
  return meta
}

/**
 * The attachment a call dials with, or null when no agent is attached. Sub-node configs go through `render`, so templates
 * see the run's data; {{secrets.*}} should stay unrendered there (a tool.http resolves them when it sends).
 */
export async function compileCallAgent(graph: WorkflowGraph, callNodeId: string, render: RenderSubNode, deps: CompileDeps = {}): Promise<AgentAttachment | null> {
  const agent = attachedAgent(graph, callNodeId)
  const call = graph.nodes.find(n => n.id === callNodeId)
  if (!agent || !call) return null
  const ac = await render(agent, withDefaults(agent.type, agent.config))
  const skillId = text(ac.skillId, 200)
  if (!skillId) return null
  const max = Number(ac.maxToolCallsPerTurn)
  const tools: string[] = []
  const custom: CustomToolSpec[] = []
  const meta: Record<string, ToolMeta> = {}
  const taken = new Set<string>()
  const keep = (name: string, m: ToolMeta) => {
    taken.add(name)
    if (Object.keys(m).length) meta[name] = m
  }
  for (const node of subNodes(graph, agent.id, 'tool')) {
    if (node.disabled) continue
    const spec = nodeSpec(node.type)
    const c = await render(node, withDefaults(node.type, node.config))
    if (spec && !spec.subNode && spec.usableAsTool) {
      // A service node as a tool: its $fromAI() fields are the parameters; run by node-tool.ts with the run's scope.
      const t = nodeToolSpec(node)
      if (!t || taken.has(t.name)) continue
      custom.push(t)
      keep(t.name, metaOf(c))
    } else if (spec?.builtinTool) {
      if (taken.has(spec.builtinTool)) continue
      tools.push(spec.builtinTool)
      const m = metaOf(c)
      if (SYNC_ONLY_TOOLS.has(spec.builtinTool)) delete m.background
      keep(spec.builtinTool, m)
    } else if (node.type === 'tool.http') {
      const name = text(c.name, 40)
      if (!name || taken.has(name)) continue
      custom.push({
        nodeId: node.id,
        kind: 'http',
        name,
        description: text(c.description, 500),
        inputSchema: paramsSchema(c.params),
        config: { connectionId: text(c.connectionId, 100), method: text(c.method, 10).toUpperCase() || 'GET', url: text(c.url, 2000), headers: record(c.headers), body: typeof c.body === 'string' ? c.body : '' },
      })
      keep(name, metaOf(c))
    } else if (isGoogleTool(node.type)) {
      const g = googleToolSpec(node.type, c)
      if (!g || taken.has(g.name)) continue
      // kind 'google' is run by nodes/google-tools.ts (runGoogleTool) from agent/custom-tools.ts.
      custom.push({ nodeId: node.id, kind: 'google', name: g.name, description: g.description, inputSchema: g.inputSchema, config: g.config })
      // Finding and booking a slot are waiting tools: the agent needs the answer.
      const m = metaOf(c)
      if (node.type !== 'tool.gmail.send') delete m.background
      keep(g.name, m)
    } else if (node.type === 'tool.event') {
      const name = text(c.name, 40)
      if (!name || taken.has(name)) continue
      custom.push({ nodeId: node.id, kind: 'event', name, description: text(c.description, 500) || `Raises the event ${name}`, inputSchema: paramsSchema(c.params), config: { event: name } })
      keep(name, {})
    } else if (node.type === 'tool.workflow') {
      const workflowId = text(c.workflowId, 100)
      const wf = workflowId && deps.workflow ? await deps.workflow(workflowId) : null
      if (!wf) continue
      const name = text(c.name, 40) || `wf_${wf.slug}`.slice(0, 40)
      if (taken.has(name)) continue
      custom.push({ nodeId: node.id, kind: 'workflow', name, description: text(c.description, 500) || wf.description || `Runs the workflow ${name}`, inputSchema: wf.inputSchema, config: { workflowId } })
      keep(name, metaOf(c))
    }
  }
  const greeting = text(ac.greeting, 500)
  const instruction = text(ac.instruction, 1000)
  const language = text(ac.language, 10)
  const outcomes = record(call.config).exits === 'outcomes' ? callOutcomes(record(call.config)) : []
  const llm = llmOf(ac)
  const memory = ac.memory === 'none' || ac.memory === 'workflow' ? ac.memory : undefined
  const memoryKey = memory === 'workflow' ? text(ac.memoryKey, 80) : ''
  const context = record(ac.context)
  const inputs = record(ac.inputs)
  return {
    nodeId: agent.id,
    skillId,
    ...(greeting ? { greeting } : {}),
    ...(instruction ? { instruction } : {}),
    ...(language ? { language } : {}),
    maxToolCallsPerTurn: Number.isFinite(max) && max >= 1 ? Math.min(Math.floor(max), 10) : 3,
    tools,
    custom,
    meta,
    ...(outcomes.length ? { outcomes } : {}),
    ...(Object.keys(llm).length ? { llm } : {}),
    ...(memory ? { memory } : {}),
    ...(memoryKey ? { memoryKey } : {}),
    ...(Object.keys(context).length ? { context } : {}),
    ...(Object.keys(inputs).length ? { inputs } : {}),
  }
}
