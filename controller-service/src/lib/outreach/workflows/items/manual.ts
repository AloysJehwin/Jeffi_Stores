// Editor runs (n8n "Execute workflow" / "Execute step"): the graph as it is in the editor, in this process, no run row.
// Dry by default. A node that waits stops the editor run there (a test execution runs it for real).

import { randomUUID } from 'node:crypto'
import { nodeSpec } from '../node-manifest'
import { getWorkflowRow } from '../store'
import { getListenState } from '../webhooks'
import { isMainEdge, type WorkflowGraph, type WorkflowNode, type WorkflowRunRow } from '../types'
import type { ChatMessage, ExecuteLog, ExecuteRequest, ExecuteResponse, ExpressionRequest, ExpressionResponse } from './api-types'
import { emptyState, ItemsEngine } from './engine'
import { asText, Evaluator } from './expression'
import { makeDeps, nodeIO, type RunEnv } from './runtime'
import type { Item, RunData, RunSource } from './types'

const EDITOR_RUN_MS = 5 * 60_000

export class ManualRunError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
}

function fakeRun(workflowId: string, graph: WorkflowGraph, dry: boolean): WorkflowRunRow {
  const now = new Date().toISOString()
  return {
    id: `manual-${randomUUID()}`,
    workflow_id: workflowId,
    version_id: '',
    subject_type: 'none',
    subject_id: null,
    status: 'running',
    current_node_id: null,
    context: { trigger: { kind: 'manual', data: {} }, vars: {}, nodes: {} },
    wait: null,
    wake_at: null,
    source: 'manual',
    source_ref: null,
    outcome: null,
    error: null,
    steps: 0,
    started_at: now,
    updated_at: now,
    finished_at: null,
    execution_id: null,
    is_test: true,
    is_dry: dry,
    parent_run_id: null,
    admitted_at: now,
  } as WorkflowRunRow
}

const triggers = (graph: WorkflowGraph) => graph.nodes.filter(n => nodeSpec(n.type)?.trigger && !n.disabled)

/** The parents feeding each input slot of `node`, from the last runs in runData; null when one is missing. */
function inputsFromRunData(graph: WorkflowGraph, node: WorkflowNode, runData: RunData): { inputs: Item[][]; source: (RunSource | null)[] } | null {
  const io = nodeIO(node)
  const inputs: Item[][] = io.inputs.map(() => [])
  const source: (RunSource | null)[] = io.inputs.map(() => null)
  const edges = graph.edges.filter(e => isMainEdge(e) && e.to === node.id)
  if (!edges.length) return null
  for (const e of edges) {
    const runs = runData[e.from]
    if (!runs?.length) return null
    const run = runs.length - 1
    const parent = graph.nodes.find(n => n.id === e.from)
    if (!parent) return null
    const slot = Math.max(0, nodeIO(parent).outputs.indexOf(e.fromPort))
    const items = runs[run].output[slot] ?? []
    const at = Math.max(0, e.toPort ? io.inputs.indexOf(e.toPort) : 0)
    // n8n takes the first parent with data for a one-input node.
    if (inputs[at].length) continue
    inputs[at] = items
    source[at] = { node: e.from, output: slot, run }
  }
  return { inputs, source }
}

async function envFor(workflowId: string, graph: WorkflowGraph, dry: boolean, logs: ExecuteLog[]): Promise<RunEnv> {
  const wf = await getWorkflowRow(workflowId)
  if (!wf) throw new ManualRunError('Workflow not found', 404)
  return {
    run: fakeRun(workflowId, graph, dry),
    graph,
    workflow: { id: wf.id, name: wf.name, slug: wf.slug, active: wf.status === 'active', timezone: wf.settings?.timezone || 'Asia/Kolkata', testNumbers: wf.settings?.testNumbers ?? [] },
    test: true,
    dry,
    vars: wf.settings?.variables ?? {},
    usePins: true,
    onLog: (node, level, message) => {
      if (logs.length < 2000) logs.push({ nodeId: node.id, level: level as ExecuteLog['level'], message, at: new Date().toISOString() })
    },
    executeWorkflow: (id, items, o) => runChildInline(id, items, o.wait, o.parent),
    respond: async (node, res) => {
      logs.push({ nodeId: node.id, level: 'info', message: `Webhook answer: ${res.status} ${asText(res.body).slice(0, 500)}`, at: new Date().toISOString() })
    },
  }
}

/** Execute Workflow from an editor run: the child's saved draft, dry like its parent, in this process. */
async function runChildInline(workflowId: string, items: Item[], wait: boolean, parent: RunEnv): Promise<Item[] | null> {
  const wf = await getWorkflowRow(workflowId)
  if (!wf) throw new ManualRunError(`Workflow ${workflowId} not found`, 404)
  const graph = wf.draft_graph
  if (graph.engine !== 'items') throw new ManualRunError(`"${wf.name}" uses the older engine: call it with the Sub-workflow node`)
  const start = graph.nodes.find(n => n.type === 'core.executeWorkflowTrigger' && !n.disabled) ?? triggers(graph)[0]
  if (!start) throw new ManualRunError(`"${wf.name}" has no trigger`)
  const logs: ExecuteLog[] = []
  const env = await envFor(workflowId, graph, parent.dry, logs)
  const engine = new ItemsEngine(graph, emptyState(), {}, makeDeps(env))
  engine.start({ start: start.id, items })
  const p = engine.run(AbortSignal.timeout(EDITOR_RUN_MS)).then(out => {
    if (out.status === 'failed') throw new ManualRunError(`Sub-workflow "${wf.name}" failed: ${out.error}`)
    const last = out.status === 'completed' && out.lastNode ? engine.runData[out.lastNode]?.at(-1) : null
    return last?.output[0] ?? []
  })
  if (!wait) {
    p.catch(() => {})
    return null
  }
  return p
}

const CALL_TRIGGERS = new Set(['core.webhook', 'core.formTrigger'])

/**
 * A Webhook or Form trigger in the editor starts from the last captured test call, as n8n's "Listen for test event"; a Chat
 * Trigger from the message typed in the editor's chat.
 */
async function applyTestCall(workflowId: string, start: WorkflowNode, env: RunEnv, chat?: ChatMessage | null): Promise<void> {
  if (start.type === 'core.chatTrigger') {
    if (chat) env.run.context.trigger = { kind: start.type, node: start.id, data: { sessionId: chat.sessionId, action: 'sendMessage', chatInput: chat.chatInput } }
    return
  }
  if (!CALL_TRIGGERS.has(start.type)) return
  const s = (await getListenState(workflowId).catch(() => null))?.sample
  // Only the call this trigger caught; an older sample with no node is anyone's.
  const body = s?.byNode?.[start.id]?.body ?? (s && !s.nodeId ? s.body : undefined)
  if (body && typeof body === 'object' && !Array.isArray(body)) env.run.context.trigger = { kind: start.type, node: start.id, data: body as Record<string, unknown> }
}

export async function executeInEditor(workflowId: string, req: ExecuteRequest): Promise<ExecuteResponse> {
  const t0 = Date.now()
  const graph = req.graph
  if (!graph?.nodes?.length) throw new ManualRunError('The workflow has no nodes')
  const logs: ExecuteLog[] = []
  const env = await envFor(workflowId, graph, req.dry !== false, logs)
  const prior: RunData = req.runData ?? {}
  let runData: RunData = {}
  const state = emptyState()
  const engine = new ItemsEngine(graph, state, runData, makeDeps(env))
  const target = req.nodeId ? graph.nodes.find(n => n.id === req.nodeId) : null
  if (req.nodeId && !target) throw new ManualRunError('That node is not in the workflow')

  if (req.mode === 'step' && target) {
    const spec = nodeSpec(target.type)
    const fed = spec?.trigger ? null : inputsFromRunData(graph, target, prior)
    if (fed) {
      // Only this node runs, on its parents' last outputs; their runs stay in the result for $('Node') lookups.
      runData = { ...prior }
      delete runData[target.id]
      engine.runData = runData
      state.runCount[target.id] = 0
      state.stack.unshift({ node: target.id, inputs: fed.inputs, source: fed.source })
      engine.setDestination(target.id)
    } else {
      const start = spec?.trigger ? target : pickTrigger(graph, target.id)
      await applyTestCall(workflowId, start, env)
      engine.start({ start: start.id, destination: target.id })
    }
  } else {
    const start = target && nodeSpec(target.type)?.trigger ? target : triggers(graph)[0]
    if (!start) throw new ManualRunError('Add a trigger to run the workflow')
    await applyTestCall(workflowId, start, env, req.chat)
    engine.start({ start: start.id })
  }

  const out = await engine.run(AbortSignal.timeout(EDITOR_RUN_MS))
  const merged: RunData = req.mode === 'step' ? { ...prior, ...engine.runData } : engine.runData
  const base = { runData: merged, logs, durationMs: Date.now() - t0, lastNodeId: state.lastNode ?? null }
  if (out.status === 'completed') return { ...base, status: 'completed' }
  if (out.status === 'waiting') return { ...base, status: 'waiting', waitingOn: out.node }
  if (out.status === 'failed') return { ...base, status: 'failed', error: { message: out.error, description: out.description, nodeId: out.node } }
  if (out.status === 'budget') return { ...base, status: 'failed', error: { message: 'The run took too many steps', nodeId: state.lastNode ?? null } }
  return { ...base, status: 'failed', error: { message: 'The run was stopped' } }
}

/** The trigger a node is reached from (first one found walking its parents), else the graph's first trigger. */
function pickTrigger(graph: WorkflowGraph, nodeId: string): WorkflowNode {
  const seen = new Set<string>()
  const queue = [nodeId]
  while (queue.length) {
    const id = queue.shift()!
    if (seen.has(id)) continue
    seen.add(id)
    const n = graph.nodes.find(x => x.id === id)
    if (n && nodeSpec(n.type)?.trigger) return n
    for (const e of graph.edges) if (isMainEdge(e) && e.to === id) queue.push(e.from)
  }
  const t = triggers(graph)[0]
  if (!t) throw new ManualRunError('Add a trigger to run the workflow')
  return t
}

/** The editor's live expression preview, over the node's input from the last editor run. */
export async function previewExpression(workflowId: string, req: ExpressionRequest): Promise<ExpressionResponse> {
  const node = req.graph?.nodes?.find(n => n.id === req.nodeId)
  if (!node) return { ok: false, error: 'That node is not in the workflow' }
  const wf = await getWorkflowRow(workflowId)
  if (!wf) return { ok: false, error: 'Workflow not found' }
  const runData = req.runData ?? {}
  const fed = inputsFromRunData(req.graph, node, runData) ?? { inputs: [[]], source: [null] }
  const ev = await Evaluator.create(
    {
      graph: req.graph,
      node,
      inputs: fed.inputs,
      source: fed.source,
      runIndex: 0,
      runData,
      workflow: { id: wf.id, name: wf.name, active: wf.status === 'active' },
      execution: { id: 'preview', mode: 'test', resumeUrl: 'https://example.invalid/resume/preview', resumeFormUrl: 'https://example.invalid/form-waiting/preview' },
      vars: wf.settings?.variables ?? {},
    },
    { zone: wf.settings?.timezone || 'Asia/Kolkata' }
  )
  try {
    const value = ev.expression(String(req.expression ?? ''), Math.max(0, Number(req.itemIndex) || 0))
    const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
    return { ok: true, value: value === undefined ? null : value, type, text: asText(value) }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message || String(e) }
  } finally {
    ev.dispose()
  }
}
