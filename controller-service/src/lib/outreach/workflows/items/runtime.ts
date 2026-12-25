// Builds what an items-engine node sees (ItemsContext) and runs it: core nodes through ITEMS_EXECUTORS, every other node
// through the per-item adapter. Used by durable runs (drive.ts) and by editor runs (manual.ts) alike.

import { createHash, createHmac } from 'node:crypto'
import { outreachPool } from '../../db'
import { nodePorts, nodeSpec } from '../node-manifest'
import type { WaitSpec, WorkflowEvent, WorkflowGraph, WorkflowNode, WorkflowRunRow } from '../types'
import { currentRunLog } from '../run-log'
import { resolveSecrets } from '../secrets'
import { newResumeToken, resumeFormUrl, resumeUrl as tokenUrl } from '../webhooks'
import type { EngineDeps, NodeIO, RunNodeArgs } from './engine'
import { NodeError } from './errors'
import { Evaluator, type ExprScope } from './expression'
import type { StaticDataSet } from './expr/sandbox'
import { itemsHttpRequest } from './http'
import { ITEMS_EXECUTORS } from './nodes'
import { rawParam } from './params'
import type { BinaryRef, HttpRequestOptions, Item, ItemsContext, ItemsResult, ItemsState, Widen } from './types'

const MAX_INLINE_BINARY = 25 * 1024 * 1024

export interface RunEnv {
  run: WorkflowRunRow
  graph: WorkflowGraph
  workflow: { id: string; name: string; slug: string; active: boolean; timezone: string; testNumbers?: string[] }
  test: boolean
  dry: boolean
  vars: Record<string, unknown>
  /** Runs another workflow (Execute Workflow); set by the caller so the runtime has no import cycle with drive/manual. */
  executeWorkflow?: (workflowId: string, items: Item[], opts: { wait: boolean; parent: RunEnv }) => Promise<Item[] | null>
  /** Saves the webhook answer where the waiting webhook call reads it. */
  respond?: (node: WorkflowNode, res: { status: number; headers?: Record<string, string>; body?: unknown }) => Promise<void>
  /** Pinned data applies (editor and test runs). */
  usePins: boolean
  /** Lines from node logs and console.log in Code nodes. */
  onLog?: (node: WorkflowNode, level: string, message: string, data?: unknown) => void
  /** Renews the run's lease on long advances. */
  heartbeat?: () => Promise<void>
  /** On a resume: the wait it ends, as it stood on the run. */
  waited?: WaitSpec | null
}

/** Ports and input slots of a node in the items engine. */
export function nodeIO(node: WorkflowNode): NodeIO {
  const spec = nodeSpec(node.type)
  const outputs = nodePorts(node)
  const raw = spec?.inputs
  const inputs = typeof raw === 'function' ? raw(node.config ?? {}) : raw ? [...raw] : ['main']
  return { outputs, inputs: inputs.length ? inputs : ['main'] }
}

/** Pinned output of a node as items per output slot: graph.pinData (n8n), else the older single pinned output. */
export function pinnedOutputs(graph: WorkflowGraph, node: WorkflowNode): Item[][] | null {
  const io = nodeIO(node)
  const pin = graph.pinData?.[node.id]
  if (Array.isArray(pin) && pin.length) return io.outputs.map((_, i) => (i === 0 ? pin.map(p => ({ json: { ...(p.json ?? {}) }, ...(p.binary ? { binary: p.binary as Item['binary'] } : {}) })) : []))
  if (node.pinned) {
    const slot = Math.max(0, io.outputs.indexOf(node.pinned.port))
    return io.outputs.map((_, i) => (i === slot ? [{ json: { ...(node.pinned!.output ?? {}) } }] : []))
  }
  return null
}

const hash = (algo: string, text: string, enc: string): string => {
  const [kind, key] = algo.startsWith('hmac:') ? ['hmac', algo.slice(5)] : ['hash', algo]
  const a = kind === 'hmac' ? key.split(':')[0] : algo
  const h = kind === 'hmac' ? createHmac(a, key.split(':').slice(1).join(':')) : createHash(a)
  return h.update(text).digest(enc === 'base64' ? 'base64' : 'hex')
}

export async function staticData(workflowId: string, scope: string): Promise<{ data: Record<string, unknown>; save(): Promise<void> }> {
  const r = await outreachPool().query(`SELECT data FROM workflow_static_data WHERE workflow_id = $1 AND scope = $2`, [workflowId, scope])
  const data = (r.rows[0]?.data as Record<string, unknown>) ?? {}
  const before = JSON.stringify(data)
  return {
    data,
    async save() {
      const now = JSON.stringify(data)
      if (now === before) return
      if (now.length > 1024 * 1024) throw new NodeError('Static data is limited to 1 MB')
      await outreachPool().query(
        `INSERT INTO workflow_static_data (workflow_id, scope, data, updated_at) VALUES ($1, $2, $3::jsonb, now())
         ON CONFLICT (workflow_id, scope) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [workflowId, scope, now]
      )
    },
  }
}

type StaticHandle = Awaited<ReturnType<typeof staticData>>
const staticCache = new WeakMap<RunEnv, Map<string, Promise<StaticHandle>>>()

/** One copy of each static data scope per execution, so retries and loops see their own changes. */
function cachedStatic(env: RunEnv, scope: string): Promise<StaticHandle> {
  let m = staticCache.get(env)
  if (!m) staticCache.set(env, (m = new Map()))
  let p = m.get(scope)
  if (!p) m.set(scope, (p = staticData(env.workflow.id, scope)))
  return p
}

async function setRunMeta(runId: string, values: Record<string, string>): Promise<void> {
  const r = await outreachPool().query(`SELECT meta FROM workflow_runs WHERE id = $1`, [runId])
  const meta: Record<string, string> = { ...((r.rows[0]?.meta as Record<string, string> | null) ?? {}) }
  for (const [k, v] of Object.entries(values)) {
    if (!/^[A-Za-z0-9_.-]{1,50}$/.test(k)) continue
    if (!(k in meta) && Object.keys(meta).length >= 20) break
    meta[k] = String(v).slice(0, 512)
  }
  await outreachPool().query(`UPDATE workflow_runs SET meta = $2::jsonb WHERE id = $1`, [runId, JSON.stringify(meta)])
}

/** The run's webhook resume token, made on first use and replaced once a webhook wait has used it. */
export function resumeTokenOf(state: ItemsState): string {
  const s = state as ItemsState & { resumeToken?: string }
  return (s.resumeToken ??= newResumeToken())
}

export function makeDeps(env: RunEnv): EngineDeps {
  return {
    io: nodeIO,
    pinned: node => (env.usePins ? pinnedOutputs(env.graph, node) : null),
    onNodeStart: async () => {
      await env.heartbeat?.()
    },
    runNode: a => runNode(env, a),
  }
}

async function runNode(env: RunEnv, a: RunNodeArgs): Promise<ItemsResult> {
  const { node } = a
  const spec = nodeSpec(node.type)
  if (!spec) throw new NodeError(`Unknown node type ${node.type}`, { fatal: true })
  const exec = ITEMS_EXECUTORS[node.type]
  const scope: ExprScope = {
    graph: env.graph,
    node,
    inputs: a.inputs,
    source: a.source,
    runIndex: a.runIndex,
    runData: a.runData,
    workflow: { id: env.workflow.id, name: env.workflow.name, active: env.workflow.active },
    execution: { id: env.run.id, mode: env.test ? 'test' : 'production', resumeUrl: tokenUrl(resumeTokenOf(a.state)), resumeFormUrl: resumeFormUrl(resumeTokenOf(a.state)) },
    vars: env.vars,
    context: a.state.nodeState[node.id],
  }
  const ev = await Evaluator.create(scope, { zone: env.workflow.timezone, hash })
  try {
    const ctx = makeContext(env, a, ev)
    let result: ItemsResult
    if (!exec) result = await (await import('./adapter')).runLegacyNode(env, ctx, a.resume)
    else if (a.resume) {
      if (!exec.resume) throw new NodeError(`${node.label || node.type} cannot be resumed`)
      result = await exec.resume(ctx, a.resume.event, a.resume.state)
    } else result = await exec.run(ctx)
    if (result.kind === 'wait' && result.wait.event === 'webhook' && !result.wait.match?.token) {
      result = { ...result, wait: { ...result.wait, match: { token: resumeTokenOf(a.state) } } }
    }
    if (a.resume && a.resume.event !== 'timeout' && (a.resume.event as WorkflowEvent).kind === 'webhook') delete (a.state as { resumeToken?: string }).resumeToken
    return result
  } finally {
    ev.dispose()
  }
}

function makeContext(env: RunEnv, a: RunNodeArgs, ev: Evaluator): ItemsContext {
  const { node } = a
  const spec = nodeSpec(node.type)
  const config = node.config ?? {}
  const label = node.label || node.type
  const log = (level: 'debug' | 'info' | 'warn' | 'error', message: string, data?: unknown) => {
    env.onLog?.(node, level, message, data)
    currentRunLog()?.add({ level, kind: 'node', message: `${label}: ${message}`, data: data ?? null, nodeId: node.id })
  }
  const ctx: ItemsContext = {
    run: env.run,
    workflow: { id: env.workflow.id, name: env.workflow.name, slug: env.workflow.slug, active: env.workflow.active, timezone: env.workflow.timezone },
    graph: env.graph,
    node,
    inputs: a.inputs,
    runIndex: a.runIndex,
    param<T = unknown>(name: string, itemIndex = 0, fallback?: T): Widen<T> {
      const raw = rawParam(config, spec, name, fallback)
      const v = ev.value(raw, itemIndex, undefined, name)
      return (v === undefined ? fallback : v) as Widen<T>
    },
    params(itemIndex = 0) {
      const all: Record<string, unknown> = {}
      for (const f of spec?.fields ?? []) {
        const raw = rawParam(config, spec, f.key)
        if (raw !== undefined) all[f.key] = raw
      }
      for (const [k, v] of Object.entries(config)) all[k] = v
      return ev.value(all, itemIndex) as Record<string, unknown>
    },
    evaluate: (expression, itemIndex = 0, extra) => ev.expression(expression, itemIndex, extra),
    rawParam: (name, fallback) => rawParam(config, spec, name, fallback),
    nodeState: {
      get: <T>() => a.state.nodeState[node.id] as T | undefined,
      set: v => {
        a.state.nodeState[node.id] = v
      },
    },
    runData: id => a.runData[id] ?? [],
    now: new Date(),
    continueOnFail: !!node.settings?.onError && node.settings.onError !== 'stop',
    errorItem: (i, e) => {
      const message = (e as Error)?.message || String(e)
      const description = (e as { description?: string })?.description
      return { json: { error: message }, error: { message, ...(description ? { description } : {}) }, pairedItem: { item: i } }
    },
    signal: a.signal,
    test: env.test,
    dry: env.dry,
    helpers: {
      async httpRequest(o: HttpRequestOptions) {
        const method = (o.method || 'GET').toUpperCase()
        if (env.dry && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
          log('info', `Dry run: ${method} ${o.url} not sent`)
          return { status: 0, headers: {}, body: { dryRun: true, method, url: o.url, query: o.query ?? null, body: o.body ?? null } }
        }
        return itemsHttpRequest(o, a.signal)
      },
      secret(name) {
        const v = resolveSecrets([name])[name]
        if (v) currentRunLog()?.addSecrets([v])
        return v
      },
      async runCode(source, mode, items) {
        ev.rescope({ inputs: [items, ...a.inputs.slice(1)] })
        const usesStatic = source.includes('$getWorkflowStaticData')
        const handles = usesStatic ? { global: await cachedStatic(env, 'global'), node: await cachedStatic(env, `node:${node.id}`) } : null
        const keep = async (statics?: StaticDataSet) => {
          if (!handles || !statics) return
          for (const k of ['global', 'node'] as const) {
            const d = handles[k].data
            for (const key of Object.keys(d)) delete d[key]
            Object.assign(d, statics[k] ?? {})
          }
          // As in n8n, only production runs keep static data; test runs see it for this execution only.
          if (!env.test) await Promise.all([handles.global.save(), handles.node.save()])
        }
        let out: { items: unknown[]; logs: string[]; statics?: StaticDataSet }
        try {
          out = ev.runCode(source, mode, undefined, !!node.settings?.onError && node.settings.onError !== 'stop', handles ? { global: handles.global.data, node: handles.node.data } : undefined)
        } catch (e) {
          await keep((e as { statics?: StaticDataSet }).statics)
          throw e
        }
        for (const line of out.logs) log('info', line)
        await keep(out.statics)
        return { items: out.items as Item[], logs: out.logs }
      },
      async storeBinary(bytes, meta) {
        if (bytes.byteLength > MAX_INLINE_BINARY) throw new NodeError(`Files are limited to ${MAX_INLINE_BINARY / 1024 / 1024} MB`)
        return { ...meta, fileSize: bytes.byteLength, data: Buffer.from(bytes).toString('base64') } as BinaryRef
      },
      async readBinary(ref) {
        if (ref.data !== undefined) return new Uint8Array(Buffer.from(ref.data, 'base64'))
        if (!ref.url) throw new NodeError('The file has no data')
        const r = await itemsHttpRequest({ method: 'GET', url: ref.url, responseFormat: 'file' }, a.signal)
        return new Uint8Array(Buffer.from(r.binary?.data ?? '', 'base64'))
      },
      staticData: scope => cachedStatic(env, scope === 'node' ? `node:${node.id}` : 'global'),
      async executeWorkflow(workflowId, items, opts) {
        if (!env.executeWorkflow) throw new NodeError('Running another workflow is not available here')
        return env.executeWorkflow(workflowId, items, { ...opts, parent: env })
      },
      async respond(res) {
        if (!env.respond) {
          log('info', 'No webhook call is waiting for an answer', res)
          return
        }
        await env.respond(node, res)
      },
      resumeUrl: () => tokenUrl(resumeTokenOf(a.state)),
      setRunMeta: values => (env.dry && env.run.id.startsWith('manual-') ? Promise.resolve() : setRunMeta(env.run.id, values)),
      async sendEmail(msg) {
        if (env.dry) {
          log('info', `Dry run: email to ${msg.to} not sent`, { subject: msg.subject })
          return { id: null }
        }
        if (process.env.MAIL_DISABLED === 'true') return { id: null }
        const { sendAuditedMail } = await import('@/lib/shared/mail-audit')
        const r = await sendAuditedMail({
          to: msg.to,
          ...(msg.from ? { from: msg.from } : {}),
          ...(msg.cc ? { cc: msg.cc } : {}),
          ...(msg.bcc ? { bcc: msg.bcc } : {}),
          ...(msg.replyTo ? { replyTo: msg.replyTo } : {}),
          subject: msg.subject.slice(0, 200),
          text: msg.text ?? undefined,
          html: msg.html ?? undefined,
          attachments: (msg.attachments ?? []).map(f => ({ filename: f.fileName ?? 'file', content: Buffer.from(f.data ?? '', 'base64'), contentType: f.mimeType })),
          kind: 'outreach_workflow',
          entityType: 'workflow_run',
          entityId: env.run.id,
          metadata: { workflowId: env.workflow.id, runId: env.run.id },
        })
        return { id: r.messageId ?? null }
      },
    },
    log,
  }
  return ctx
}
