import { graphTools, nodeById } from './graph'
import { NODE_MANIFEST, nodePorts, nodeSpec } from './node-manifest'
import { buttonLabels } from './nodes/channels'
import { at, minutesOf, NIL_UUID } from './nodes/shared'
import type { NodeContext } from './nodes/types'
import { redact, redactHeaders } from './redact'
import { RunLogger, withRunLog, type LogLine } from './run-log'
import type { NodeResult, WorkflowRunRow } from './types'

// Dry runs (WP3.2, contract C8): `run.is_dry` / `ctx.dry` mean "send nothing". The engine's dry branch (engine/execute.ts) calls
// dryNode() before a node's executor, so no channel node or http.request needs a check of its own.

/** Channel nodes that are not flagged `channel` in the manifest but still send (they have no phone to lock). */
const SENDS_WITHOUT_PHONE = ['email.send']

/** The single list of nodes a dry run renders instead of running: every manifest `channel` node, plus email. */
export const dryChannelTypes = (): string[] => [...Object.keys(NODE_MANIFEST).filter(t => NODE_MANIFEST[t].channel), ...SENDS_WITHOUT_PHONE]
export const isDryChannel = (type: string): boolean => !!nodeSpec(type)?.channel || SENDS_WITHOUT_PHONE.includes(type)

/**
 * Nodes that change real records or reach people other than by a channel: staff bells and tickets, the contact's record and
 * lists (tags and lists can start other workflows), events that start other workflows' runs, a Showcase build, an order's
 * COD answer. A dry run records what they would do and changes nothing.
 */
export const DRY_SIDE_EFFECTS = ['notify.staff', 'support.ticket', 'event.emit', 'contact.optout', 'contact.handoff', 'contact.tag', 'contact.update', 'contact.note', 'list.add', 'showcase.build', 'store.cod_confirm', 'memory.write']

/** An AI node that works through the gateway and sends nothing itself. */
export const isAiNode = (type: string): boolean => !isDryChannel(type) && (type.startsWith('ai.') || type === 'agent.router')

/** Node-config flags (read raw, so a template can't change them): `skipAiInDryRun` on AI nodes, `sendInDryRun` on http.request. */
const flag = (ctx: Pick<NodeContext, 'node'>, key: string): boolean => (ctx.node.config as Record<string, unknown> | undefined)?.[key] === true

export const isDry = (ctx: Pick<NodeContext, 'dry' | 'run'>): boolean => ctx.dry ?? !!ctx.run?.is_dry

const maskedPhone = (p: string | null | undefined): string | null => (p ? `${'•'.repeat(Math.max(0, p.length - 4))}${p.slice(-4)}` : null)
const okPort = (ctx: NodeContext): string => nodePorts(ctx.node).find(p => p !== 'error' && p !== 'failed' && p !== 'timeout') ?? 'out'
const str = (v: unknown, max = 2000) => String(v ?? '').slice(0, max)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** Exactly what the node would send, from its rendered config: template, variables, buttons, the call's agent and inputs. */
export function wouldSend(ctx: NodeContext): Record<string, unknown> {
  const c = ctx.config
  const to = maskedPhone(ctx.contact.phone)
  switch (ctx.node.type) {
    case 'whatsapp.template':
      return { channel: 'whatsapp', kind: 'template', to, template: c.template ?? null, variables: obj(c.variables) }
    case 'whatsapp.text':
      return { channel: 'whatsapp', kind: 'text', to, text: str(c.text, 4000) }
    case 'sms.template':
      return { channel: 'sms', kind: 'template', to, template: c.template ?? null, variables: obj(c.variables) }
    case 'link.send':
      return { channel: 'whatsapp', kind: 'link', to, link: c.link ?? 'preview' }
    case 'whatsapp.media':
      return { channel: 'whatsapp', kind: c.mediaKind === 'document' ? 'document' : 'image', to, url: str(c.url), caption: str(c.caption, 1000), filename: str(c.filename, 100) }
    case 'whatsapp.buttons':
      return { channel: 'whatsapp', kind: 'buttons', to, body: str(c.body, 1024), buttons: buttonLabels(c.buttons) }
    case 'email.send':
      return { channel: 'email', to: str(c.to, 200), subject: str(c.subject, 200), body: str(c.body, 5000) }
    case 'ai.respond':
      return { channel: 'whatsapp', kind: 'ai_text', to, instruction: str(c.instruction), agent: c.skillId ?? null, note: 'The AI writes the text when it really runs.' }
    case 'ai.agent':
    case 'agent.team':
      return { channel: 'agent', to, agent: c.skillId ?? c.agents ?? null, instruction: str(c.instruction), inputs: obj(c.inputs) }
    case 'call.place':
      return { channel: 'voice', to, agent: c.skillId ?? null, instruction: str(c.instruction), inputs: obj(c.inputs) }
    case 'showcase.publish':
      return { channel: 'whatsapp', kind: 'publish_site', to, note: 'Takes the Showcase site live and sends the live and claim links.' }
    default:
      return { channel: 'whatsapp', kind: ctx.node.type, to, config: c }
  }
}

/** Nodes that park after sending: the event they wait on never arrives in a dry run, "Simulate" takes an exit by hand instead. */
function dryWait(ctx: NodeContext): { event: 'whatsapp.reply' | 'agent.finished' | 'call.ended'; match: Record<string, unknown>; minutes: number } | null {
  const fake = `dry:${ctx.run.id}:${ctx.node.id}`
  switch (ctx.node.type) {
    case 'whatsapp.buttons':
      return { event: 'whatsapp.reply', match: {}, minutes: minutesOf(ctx.config.timeoutMinutes, 1440) }
    case 'ai.agent':
    case 'agent.team':
      return { event: 'agent.finished', match: { jobId: fake }, minutes: minutesOf(ctx.config.timeoutMinutes, 4320) }
    case 'call.place':
      return { event: 'call.ended', match: { callId: fake }, minutes: minutesOf(ctx.config.timeoutMinutes, 60) }
    default:
      return null
  }
}

/** The step output of a channel node in a dry run: nothing sent, what would be, and the wait it would park on. */
export function dryChannelResult(ctx: NodeContext): NodeResult {
  const send = wouldSend(ctx)
  const output: Record<string, unknown> = { dry: true, ok: true, sent: false, wouldSend: send }
  if (ctx.node.type === 'whatsapp.buttons') output.buttons = buttonLabels(ctx.config.buttons)
  const w = dryWait(ctx)
  if (w) return { kind: 'wait', wait: { event: w.event, match: w.match, timeoutAt: at(ctx.now, w.minutes).toISOString() }, output }
  return { kind: 'next', port: okPort(ctx), output }
}

/** http.request in a dry run: GET is read-only and goes out; anything else returns the request it would have made. */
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
  if (DRY_SIDE_EFFECTS.includes(type)) return drySideEffect(ctx)
  if (type === 'http.request') return dryHttp(ctx)
  if (isAiNode(type) && flag(ctx, 'skipAiInDryRun')) return skippedAi(ctx)
  return null
}

// ---- test a step ----

/** Nodes that start runs, wait on other systems, change the contact for good or take it off the lists: never run alone. */
const NOT_ALONE = new Set(['flow.subworkflow', 'flow.for_each_run', 'event.emit', 'showcase.build', 'contact.optout', 'contact.handoff', 'human.approval', 'human.task', 'notify.staff', 'support.ticket'])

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
 * Runs one node of the workflow's draft in dry mode against a picked run's context (or the given scope) and says what it
 * did. No run row is created or changed. AI nodes run for real (billed) unless the node skips AI in dry runs.
 */
export async function testStep(input: { workflowId: string; nodeId: string; runId?: string | null; scope?: TestScope }): Promise<TestStepResult> {
  const { getWorkflowRow } = await import('./store')
  const wf = await getWorkflowRow(input.workflowId)
  if (!wf) return { ok: false, status: 404, error: 'Workflow not found' }
  const graph = wf.draft_graph
  const node = nodeById(graph).get(input.nodeId)
  if (!node) return { ok: false, status: 404, error: 'Node not found in the draft' }
  const spec = nodeSpec(node.type)
  if (!spec) return { ok: false, status: 400, error: `Unknown node type ${node.type}` }
  if (spec.trigger) return { ok: true, port: null, output: {}, logs: [], unavailable: 'A trigger starts a run; test the nodes after it.' }
  if (NOT_ALONE.has(node.type)) return { ok: true, port: null, output: {}, logs: [], unavailable: "Can't test this node alone: it starts runs, waits on people or changes the contact. Use a dry run." }

  const { getRun } = await import('./runs')
  const { freshContact, NO_CONTACT, nodeContext } = await import('./engine/state')
  let base: WorkflowRunRow | null = null
  if (input.runId) {
    const found = await getRun(input.runId)
    if (!found || found.run.workflow_id !== wf.id) return { ok: false, status: 404, error: 'Run not found' }
    base = found.run
  }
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
      trigger: (input.scope?.trigger ? { kind: base?.context.trigger?.kind ?? 'manual', data: input.scope.trigger } : base?.context.trigger) ?? { kind: 'manual', data: {} },
      vars: input.scope?.vars ?? base?.context.vars ?? {},
      nodes: input.scope?.nodes ?? base?.context.nodes ?? {},
    },
    is_dry: true,
    lease_token: null,
  } as WorkflowRunRow
  const contact = run.subject_type === 'contact' ? await freshContact(run.subject_id) : NO_CONTACT
  if (!contact || (contact === NO_CONTACT && (spec.needsContact || spec.channel))) return { ok: false, status: 409, error: 'This node needs a contact: pick a run that has one.' }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(new Error('node_timeout')), TEST_TIMEOUT_MS)
  const log = new Capture(run.id, wf.id)
  log.nodeId = node.id
  try {
    const l = { wf, graph, nodes: nodeById(graph), tools: graphTools(graph) }
    const ctx = await withRunLog(log, () => nodeContext(run, l, node, contact, now, ctrl.signal))
    ctx.dry = true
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
