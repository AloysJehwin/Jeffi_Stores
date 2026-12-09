import { normalizePhone } from '../phone'
import { graphTools, nodeById, triggerNode } from './graph'
import { exampleRow, subjectInput, workflowInputs } from './inputs'
import { NODE_HOOKS, hooksOf } from './library/hooks'
import { DRY, maskedPhone } from './library/dry'
import { NODE_MANIFEST, nodePorts, nodeSpec, nodeWaits } from './node-manifest'
import { at, minutesOf, NIL_UUID } from './nodes/shared'
import type { NodeContext } from './nodes/types'
import { NO_CONTACT, recipientScope } from './recipient'
import { redact, redactHeaders } from './redact'
import { RunLogger, withRunLog, type LogLine } from './run-log'
import { isMainEdge, type NodeResult, type WorkflowRunRow } from './types'

// Dry runs (WP3.2, contract C8): `run.is_dry` / `ctx.dry` mean "send nothing". The engine's dry branch (engine/execute.ts) calls
// dryNode() before a node's executor, so no channel node or request node needs a check of its own. What each node would
// send comes from library/dry; the per-type facts (side effect, waits, requests) from library/hooks.

/** The single list of nodes a dry run renders instead of running: every manifest `channel` node, plus those that send without a phone (email). */
export const dryChannelTypes = (): string[] => [...Object.keys(NODE_MANIFEST).filter(t => NODE_MANIFEST[t].channel), ...Object.keys(NODE_HOOKS).filter(t => NODE_HOOKS[t].sendsWithoutPhone)]
export const isDryChannel = (type: string): boolean => !!nodeSpec(type)?.channel || !!hooksOf(type).sendsWithoutPhone

/**
 * Nodes that change real records or reach people other than by a channel: staff bells and tickets, the contact's record and
 * lists (tags and lists can start other workflows), events that start other workflows' runs, a Showcase build, an order's
 * COD answer. A dry run records what they would do and changes nothing.
 */
export const DRY_SIDE_EFFECTS: string[] = Object.keys(NODE_HOOKS).filter(t => NODE_HOOKS[t].sideEffect)

/** An AI node that works through the gateway and sends nothing itself. */
export const isAiNode = (type: string): boolean => !isDryChannel(type) && (type.startsWith('ai.') || !!hooksOf(type).ai)

/** Node-config flags (read raw, so a template can't change them): `skipAiInDryRun` on AI nodes, `sendInDryRun` on requests. */
const flag = (ctx: Pick<NodeContext, 'node'>, key: string): boolean => (ctx.node.config as Record<string, unknown> | undefined)?.[key] === true

export const isDry = (ctx: Pick<NodeContext, 'dry' | 'run'>): boolean => ctx.dry ?? !!ctx.run?.is_dry

const okPort = (ctx: NodeContext): string => nodePorts(ctx.node).find(p => p !== 'error' && p !== 'failed' && p !== 'timeout') ?? 'out'
const str = (v: unknown, max = 2000) => String(v ?? '').slice(0, max)

/** Exactly what the node would send, from its rendered config; a node without its own description gets the generic one. */
export function wouldSend(ctx: NodeContext): Record<string, unknown> {
  const own = DRY[ctx.node.type]
  if (own) return own(ctx)
  return { channel: 'whatsapp', kind: ctx.node.type, to: maskedPhone(ctx.contact.phone), config: ctx.config }
}

/** Nodes that park after sending: the event they wait on never arrives in a dry run, "Simulate" takes an exit by hand instead. */
function dryWait(ctx: NodeContext): { event: 'whatsapp.reply' | 'agent.finished' | 'call.ended'; match: Record<string, unknown>; minutes: number } | null {
  const w = hooksOf(ctx.node.type).dryWait
  const spec = nodeSpec(ctx.node.type)
  // A service node parks only on an operation that waits (WhatsApp: send and wait, wait for reply).
  if (!w || (spec?.operations?.length && !nodeWaits(spec, ctx.config))) return null
  return { event: w.event, match: w.matchKey ? { [w.matchKey]: `dry:${ctx.run.id}:${ctx.node.id}` } : {}, minutes: minutesOf(ctx.config.timeoutMinutes, w.minutes) }
}

/** The step output of a channel node in a dry run: nothing sent, what would be, and the wait it would park on. */
export function dryChannelResult(ctx: NodeContext): NodeResult {
  const send = wouldSend(ctx)
  const output: Record<string, unknown> = { dry: true, ok: true, sent: false, wouldSend: send }
  if (Array.isArray(send.buttons)) output.buttons = send.buttons
  const w = dryWait(ctx)
  if (w) return { kind: 'wait', wait: { event: w.event, match: w.match, timeoutAt: at(ctx.now, w.minutes).toISOString() }, output }
  return { kind: 'next', port: okPort(ctx), output }
}

/** A request node in a dry run: GET is read-only and goes out; anything else returns the request it would have made. */
function dryHttp(ctx: NodeContext): NodeResult | null {
  const method = String(ctx.config.method || 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST'
  if (method === 'GET' || flag(ctx, 'sendInDryRun')) return null
  const o = { maskPhones: true }
  return {
    kind: 'next',
    port: 'ok',
    output: { dry: true, ok: true, sent: false, wouldSend: { channel: 'http', method, url: str(ctx.config.url), headers: redactHeaders(ctx.config.headers, o), body: redact(ctx.config.body ?? null, o) } },
  }
}

/** A side-effect node in a dry run: what it would do, on its first regular exit (an End for opt-out, which has none). */
function drySideEffect(ctx: NodeContext): NodeResult {
  const output = { dry: true, ok: true, applied: false, wouldDo: { type: ctx.node.type, config: redact(ctx.config, { maskPhones: true }) } }
  if (!nodePorts(ctx.node).length) return { kind: 'end', outcome: `dry:${ctx.node.type}`, output }
  return { kind: 'next', port: okPort(ctx), output }
}

/** An AI node told to skip in dry runs: its pinned output, else a stub on its first regular exit. */
function skippedAi(ctx: NodeContext): NodeResult {
  const pin = ctx.node.pinned
  if (pin && nodePorts(ctx.node).includes(pin.port)) return { kind: 'next', port: pin.port, output: { ...pin.output, dry: true, skippedAi: true } }
  return { kind: 'next', port: okPort(ctx), output: { dry: true, ok: true, skippedAi: true, stub: true } }
}

/**
 * The dry branch of the engine: a result to use instead of running the node, or null to run it as usual (read-only nodes,
 * GET requests, AI nodes that run through the gateway and are billed).
 */
export function dryNode(ctx: NodeContext): NodeResult | null {
  const type = ctx.node.type
  if (isDryChannel(type)) return dryChannelResult(ctx)
  if (hooksOf(type).sideEffect) return drySideEffect(ctx)
  if (hooksOf(type).dryRequest) return dryHttp(ctx)
  if (isAiNode(type) && flag(ctx, 'skipAiInDryRun')) return skippedAi(ctx)
  return null
}

// ---- test a step ----

export interface TestScope {
  trigger?: Record<string, unknown>
  vars?: Record<string, unknown>
  nodes?: Record<string, unknown>
}

export type TestStepResult =
  | { ok: true; port: string | null; output: Record<string, unknown>; logs: LogLine[]; unavailable?: string; wait?: unknown; error?: string }
  | { ok: false; status: number; error: string }

/** Collects the lines a node logs instead of writing them: a test step leaves nothing in the run log. */
class Capture extends RunLogger {
  lines: LogLine[] = []
  add(line: LogLine) {
    this.lines.push(redact({ ...line, nodeId: line.nodeId ?? this.nodeId }, { secrets: [...this.secretValues] }))
  }
  async flush() {}
}

const TEST_TIMEOUT_MS = 30_000

/**
 * Runs one node of the workflow's draft in dry mode against a picked run's context (or the given input and scope) and says
 * what it did. No run row is created or changed. Without a run the input is `input`, else the trigger's first sample row,
 * else an example row of the declared inputs. AI nodes run for real (billed) unless the node skips AI in dry runs.
 */
export async function testStep(input: { workflowId: string; nodeId: string; runId?: string | null; input?: Record<string, unknown>; scope?: TestScope }): Promise<TestStepResult> {
  const { getWorkflowRow } = await import('./store')
  const wf = await getWorkflowRow(input.workflowId)
  if (!wf) return { ok: false, status: 404, error: 'Workflow not found' }
  const graph = wf.draft_graph
  const node = nodeById(graph).get(input.nodeId)
  if (!node) return { ok: false, status: 404, error: 'Node not found in the draft' }
  const spec = nodeSpec(node.type)
  if (!spec) return { ok: false, status: 400, error: `Unknown node type ${node.type}` }
  if (spec.trigger) return { ok: true, port: null, output: {}, logs: [], unavailable: 'A trigger starts a run; test the nodes after it.' }
  if (hooksOf(node.type).testAlone === false) return { ok: true, port: null, output: {}, logs: [], unavailable: "Can't test this node alone: it starts runs, waits on people or changes the contact. Use a dry run." }

  const { getRun } = await import('./runs')
  const { nodeContext } = await import('./engine/state')
  let base: WorkflowRunRow | null = null
  if (input.runId) {
    const found = await getRun(input.runId)
    if (!found || found.run.workflow_id !== wf.id) return { ok: false, status: 404, error: 'Run not found' }
    base = found.run
  }
  const sample = (triggerNode(graph)?.config?.sample as Record<string, unknown>[] | undefined)?.[0]
  const row = input.input ?? (base ? undefined : sample ?? exampleRow(workflowInputs(graph)))
  const now = new Date()
  const run: WorkflowRunRow = {
    ...(base ?? {
      id: NIL_UUID,
      workflow_id: wf.id,
      version_id: wf.current_version_id ?? NIL_UUID,
      subject_type: 'none',
      subject_id: null,
      status: 'running',
      current_node_id: node.id,
      wait: null,
      wake_at: null,
      source: 'manual',
      source_ref: null,
      outcome: null,
      error: null,
      steps: 0,
      started_at: now.toISOString(),
      updated_at: now.toISOString(),
      finished_at: null,
      execution_id: null,
      is_test: false,
      parent_run_id: null,
      admitted_at: null,
    }),
    context: {
      trigger: (input.scope?.trigger ? { kind: base?.context.trigger?.kind ?? 'manual', data: input.scope.trigger } : row ? { kind: base?.context.trigger?.kind ?? 'manual', data: row } : base?.context.trigger) ?? { kind: 'manual', data: {} },
      vars: input.scope?.vars ?? base?.context.vars ?? {},
      nodes: input.scope?.nodes ?? base?.context.nodes ?? {},
      prev: base?.context.prev ?? graph.edges.find(e => isMainEdge(e) && e.to === node.id)?.from ?? null,
    },
    is_dry: true,
    lease_token: null,
  } as WorkflowRunRow
  // A stand-in recipient: the run's subject phone from the input. No stored contact is read or written.
  const data = (run.context.trigger?.data ?? {}) as Record<string, unknown>
  const subject = subjectInput(graph)
  const phone = normalizePhone(subject ? data[subject] : null)
  const contact = phone ? Object.freeze({ ...NO_CONTACT, id: NIL_UUID, phone }) : NO_CONTACT

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(new Error('node_timeout')), TEST_TIMEOUT_MS)
  const log = new Capture(run.id, wf.id)
  log.nodeId = node.id
  try {
    const l = { wf, graph, nodes: nodeById(graph), tools: graphTools(graph) }
    const ctx = await withRunLog(log, () => nodeContext(run, l, node, contact, now, ctrl.signal))
    ctx.dry = true
    const to = normalizePhone(String(ctx.config.to ?? ''))
    if (to) {
      ctx.contact = Object.freeze({ ...NO_CONTACT, id: NIL_UUID, phone: to })
      ctx.scope = { ...ctx.scope, recipient: recipientScope(ctx.contact) }
    }
    const { execute } = await import('./engine/execute')
    const result = await withRunLog(log, () => Promise.race([execute(ctx, spec), new Promise<never>((_, rej) => ctrl.signal.addEventListener('abort', () => rej(new Error('node_timeout'))))]))
    const logs = log.lines
    switch (result.kind) {
      case 'next':
        return { ok: true, port: result.port, output: result.output ?? {}, logs }
      case 'wait':
        return { ok: true, port: null, output: { ...(result.output ?? {}), waiting: true }, wait: result.wait, logs }
      case 'delay':
        return { ok: true, port: 'out', output: { until: result.until, ...(result.blocked ? { blocked: result.reason } : {}) }, logs }
      case 'end':
        return { ok: true, port: null, output: { outcome: result.outcome, ...(result.output ?? {}) }, logs }
      default:
        return { ok: true, port: null, output: {}, error: result.error, logs }
    }
  } catch (e) {
    return { ok: true, port: null, output: {}, error: ((e as Error)?.message || 'error').slice(0, 300), logs: log.lines }
  } finally {
    clearTimeout(timer)
  }
}
