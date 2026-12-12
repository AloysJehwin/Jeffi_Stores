// Runs an app node (call, WhatsApp, Showcase, AI, store...) in the items engine: once per input item, in order. Its config
// takes n8n expressions ('={{ $json.phone }}') and the older {{json.x}} templates; its exit picks the output slot and its
// output becomes the item's json. A node that waits parks the run on that item and the rest follow once it resumes. The
// recipient is the node's To, else the item's phone, else the run's subject; every outreach guard still applies.

import { executorOf } from '../library/registry'
import { keepsSecrets } from '../library/hooks'
import { nodeSpec, type NodeSpec } from '../node-manifest'
import { graphTools, withDefaults } from '../graph'
import { isKeepWaiting, isReWait, type NodeContext } from '../nodes/types'
import { NO_CONTACT, recipientScope } from '../recipient'
import { renderTemplateAsync } from '../template'
import { isTestRecipient } from '../test-numbers'
import type { NodeResult, WaitSpec, WorkflowEvent } from '../types'
import { NodeError } from './errors'
import type { RunEnv } from './runtime'
import type { Item, ItemsContext, ItemsResult } from './types'
import { nodeIO } from './runtime'

interface AdapterState {
  /** The item the node is parked on. */
  i: number
  /** Results of the items before it: [slot, json] (null slot: the item ended there). */
  done: [number | null, Record<string, unknown>][]
  /** The wait it is parked on (kept for a resume that keeps waiting). */
  wait?: Omit<WaitSpec, 'nodeId'>
  /** Held back by the dialler: the item runs again when the time comes. */
  retry?: boolean
  /** What a delay hands on when it ends. */
  after?: { port: string; output: Record<string, unknown> }
}

const asObject = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

/** Output json of one item: the node's output, else the item passed on unchanged. */
const jsonOf = (output: unknown, item: Item | undefined): Record<string, unknown> => asObject(output) ?? { ...(item?.json ?? {}) }

async function legacyContext(env: RunEnv, ctx: ItemsContext, spec: NodeSpec, i: number): Promise<NodeContext> {
  const item = ctx.inputs[0]?.[i] ?? { json: {} }
  const { node, run } = ctx
  // n8n expressions first (per item), then {{templates}} over the same item.
  const evaluated = ctx.params(i)
  const prevNodes: Record<string, unknown> = { ...(run.context.nodes ?? {}) }
  for (const n of ctx.graph.nodes) {
    const runs = ctx.runData(n.id)
    const last = runs[runs.length - 1]
    const first = last?.output.find(o => o.length)?.[0]
    if (first) prevNodes[n.id] = first.json
  }
  const contact = await baseContact(run.subject_id)
  const scope = {
    input: run.context.trigger?.data ?? {},
    json: item.json,
    recipient: recipientScope(contact),
    contact: contact === NO_CONTACT ? { ...item.json } : { ...item.json, phone: contact.phone, id: contact.id, language: contact.language },
    trigger: run.context.trigger,
    vars: run.context.vars ?? {},
    nodes: prevNodes,
    env: env.vars,
    run: { id: run.id, workflowId: run.workflow_id, source: run.source, test: !!run.is_test, startedAt: run.started_at },
  }
  const config = (await renderTemplateAsync(withDefaults(node.type, evaluated), scope, keepsSecrets(node.type) ? { keep: (p: string) => p.startsWith('secrets.') } : undefined)) as Record<string, any>
  // A channel node with no To reaches the item's phone (a list of leads), else the run's subject.
  if (spec.channel && !String(config.to ?? '').trim()) {
    const phone = item.json.phone ?? item.json.to ?? item.json.mobile
    if (typeof phone === 'string' || typeof phone === 'number') config.to = String(phone)
  }
  return {
    run,
    workflow: { id: env.workflow.id, slug: env.workflow.slug, testNumbers: env.workflow.testNumbers ?? [] },
    graph: ctx.graph,
    node,
    config,
    contact,
    scope,
    allowedTools: graphTools(ctx.graph),
    now: new Date(),
    signal: ctx.signal,
    dry: env.dry,
    testRecipient: contact !== NO_CONTACT && (await isTestRecipient(contact.phone, { testNumbers: env.workflow.testNumbers ?? [] } as never)),
  }
}

async function baseContact(subjectId: string | null) {
  if (!subjectId) return NO_CONTACT
  const { freshContact } = await import('../engine/state')
  return (await freshContact(subjectId)) ?? NO_CONTACT
}

function finish(ctx: ItemsContext, done: AdapterState['done']): ItemsResult {
  const io = nodeIO(ctx.node)
  const outputs: Item[][] = io.outputs.map(() => [])
  done.forEach(([slot, json], i) => {
    if (slot === null) return
    ;(outputs[slot] ??= []).push({ json, pairedItem: { item: i } })
  })
  return { kind: 'output', outputs }
}

/** Applies one item's NodeResult; a result for the caller when the node parks or stops, else null to go on. */
function applyResult(ctx: ItemsContext, st: AdapterState, r: NodeResult): ItemsResult | null {
  const io = nodeIO(ctx.node)
  const item = ctx.inputs[0]?.[st.i]
  const slotOf = (port: string) => Math.max(0, io.outputs.indexOf(port))
  switch (r.kind) {
    case 'next': {
      // The run engine's error exits carry the error on the item, as n8n's error output does.
      const json = jsonOf(r.output, item)
      st.done.push([io.outputs.length ? slotOf(r.port) : null, json])
      return null
    }
    case 'end':
      st.done.push([null, jsonOf(r.output, item)])
      return null
    case 'fail':
      throw new NodeError(r.error, { itemIndex: st.i })
    case 'wait':
      st.wait = r.wait
      return { kind: 'wait', wait: r.wait, state: { ...st } }
    case 'delay':
      if (r.blocked) return { kind: 'delay', until: r.until, state: { ...st, retry: true } }
      return { kind: 'delay', until: r.until, state: { ...st, after: { port: 'out', output: { until: r.until } } } }
    default:
      throw new NodeError('The node returned an invalid result', { itemIndex: st.i })
  }
}

async function runFrom(env: RunEnv, ctx: ItemsContext, spec: NodeSpec, st: AdapterState): Promise<ItemsResult> {
  const { execute } = await import('../engine/execute')
  const items = ctx.inputs[0] ?? []
  for (; st.i < items.length; st.i++) {
    if (ctx.signal.aborted) throw new NodeError('The run was stopped')
    const nctx = await legacyContext(env, ctx, spec, st.i)
    const r = await execute(nctx, spec)
    const parked = applyResult(ctx, st, r)
    if (parked) return parked
    remember(ctx, st)
  }
  return finish(ctx, st.done)
}

/** Keeps the latest output on run.context.nodes so older {{nodes.<id>.x}} templates further on still read it. */
function remember(ctx: ItemsContext, st: AdapterState): void {
  const last = st.done[st.done.length - 1]
  if (last) ctx.run.context.nodes = { ...(ctx.run.context.nodes ?? {}), [ctx.node.id]: last[1] }
}

export async function runLegacyNode(env: RunEnv, ctx: ItemsContext, resume?: { event: WorkflowEvent | 'timeout'; state: unknown }): Promise<ItemsResult> {
  const spec = nodeSpec(ctx.node.type)
  if (!spec) throw new NodeError(`Unknown node type ${ctx.node.type}`, { fatal: true })
  if (spec.subNode) throw new NodeError(`${ctx.node.label || ctx.node.type} attaches to another node and does not run as a step`)
  // A trigger hands on what started the run.
  if (spec.trigger) {
    const io = nodeIO(ctx.node)
    return { kind: 'output', outputs: io.outputs.map((_, i) => (i === 0 ? ctx.inputs[0] ?? [{ json: {} }] : [])) }
  }
  if (!executorOf(ctx.node.type)) throw new NodeError(`No executor for ${ctx.node.type}`, { fatal: true })
  if (!resume) return runFrom(env, ctx, spec, { i: 0, done: [] })

  const st = { ...(resume.state as AdapterState) }
  st.done = [...(st.done ?? [])]
  if (st.retry) {
    delete st.retry
    return runFrom(env, ctx, spec, st)
  }
  if (st.after) {
    st.done.push([Math.max(0, nodeIO(ctx.node).outputs.indexOf(st.after.port)), st.after.output])
    delete st.after
    remember(ctx, st)
    st.i++
    return runFrom(env, ctx, spec, st)
  }
  const exec = executorOf(ctx.node.type)!
  const nctx = await legacyContext(env, ctx, spec, st.i)
  const io = nodeIO(ctx.node)
  const fallback = () => {
    const port = resume.event === 'timeout' ? (io.outputs.includes('timeout') ? 'timeout' : io.outputs.includes('failed') ? 'failed' : io.outputs[0] ?? 'out') : io.outputs[0] ?? 'out'
    return { port, output: resume.event === 'timeout' ? { timedOut: true } : { ...(resume.event as WorkflowEvent).data } }
  }
  const out = exec.resume ? await exec.resume(nctx, resume.event) : fallback()
  if (isReWait(out)) return { kind: 'wait', wait: out.wait, state: { ...st, wait: out.wait } }
  if (isKeepWaiting(out)) {
    if (!st.wait) throw new NodeError('The node lost its wait')
    return { kind: 'wait', wait: { ...st.wait, ...(out.match ? { match: out.match } : {}) }, state: st }
  }
  const json = jsonOf(out.output, ctx.inputs[0]?.[st.i])
  st.done.push([io.outputs.length ? Math.max(0, io.outputs.indexOf(out.port)) : null, json])
  delete st.wait
  remember(ctx, st)
  st.i++
  return runFrom(env, ctx, spec, st)
}
