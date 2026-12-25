import { TOOL_ARGS_KEY } from './expr'
import { fromAIParams } from './expr/from-ai'
import { execute } from './engine/execute'
import { freshContact, load, NO_CONTACT, nodeContext, runLog } from './engine/state'
import { nodeSpec, toolable } from './node-manifest'
import { nodeToolName } from './node-tool-spec'
import { outreachPool } from '../db'
import { toRun } from './runs'
import type { OutreachCall } from '../types'
import type { NodeResult } from './types'

// Runs a node that hangs under an agent as its tool (node-tool-spec.ts): the node's own executor, with the run's scope and the
// arguments the model gave standing in for its $fromAI() fields. The engine's guards apply as for any step (dry run, test numbers,
// opt-out and quiet hours, the per-phone lock), so a tool can do nothing its node could not.

const TEXT_CAP = 1500
const DEFAULT_TIMEOUT_S = 20

export interface NodeToolResult {
  ok: boolean
  /** What the model reads: the node's output as JSON, cut short. */
  text?: string
  output?: Record<string, unknown>
  error?: string
}

export interface NodeToolInput {
  runId: string
  nodeId: string
  args: unknown
  timeoutS?: number
  /** The live call the agent runs it on. */
  callId?: string
  signal?: AbortSignal
}

const clip = (v: unknown): string => {
  const s = typeof v === 'string' ? v : JSON.stringify(v) ?? ''
  return s.length > TEXT_CAP ? `${s.slice(0, TEXT_CAP)}…` : s
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Only the declared $fromAI keys travel, so the model cannot set anything else. One inside an object that is not declared
 * counts too: an agent's text may name it the way the built-in tool takes it (contact.use_called_number).
 */
function declared(config: Record<string, unknown>, raw: unknown): Record<string, unknown> {
  const given = isObject(raw) ? raw : {}
  const params = fromAIParams(config)
  const inside = Object.entries(given).flatMap(([k, v]) => (isObject(v) && !params.some(p => p.key === k) ? [v] : []))
  const out: Record<string, unknown> = {}
  for (const { key } of params) {
    const from = [given, ...inside].find(o => o[key] !== undefined && o[key] !== null)
    if (from) out[key] = from[key]
  }
  return out
}

/** A step's result as a tool's: ok when it took a non-error exit. Ended or held back, the engine's gate refused the send: its reason is the error. */
function asToolResult(r: NodeResult): NodeToolResult {
  if (r.kind === 'fail') return { ok: false, error: r.error }
  if (r.kind === 'end') return { ok: false, error: r.outcome }
  if (r.kind === 'delay' && r.blocked && r.reason) return { ok: false, error: r.reason }
  if (r.kind !== 'next') return { ok: false, error: 'not_a_tool: this node waits' }
  const output = r.output ?? {}
  const bad = r.port === 'error' || r.port === 'failed'
  const error = bad ? String((output as { error?: unknown }).error ?? r.port) : undefined
  return { ok: !bad, output, text: clip(output), ...(error ? { error } : {}) }
}

export async function runNodeTool(i: NodeToolInput): Promise<NodeToolResult> {
  const r = await outreachPool().query(`SELECT * FROM workflow_runs WHERE id = $1`, [i.runId])
  if (!r.rows[0]) return { ok: false, error: 'run_missing' }
  const run = toRun(r.rows[0])
  const l = await load(run)
  const node = l?.nodes.get(i.nodeId)
  const spec = node ? nodeSpec(node.type) : null
  if (!l || !node || !spec) return { ok: false, error: 'tool_missing' }
  if (node.disabled || !toolable(spec, node.config ?? {})) return { ok: false, error: 'not_a_tool' }
  const contact = (run.subject_type === 'contact' ? await freshContact(run.subject_id) : NO_CONTACT) ?? NO_CONTACT
  const args = declared(node.config ?? {}, i.args)
  const ctrl = new AbortController()
  const onAbort = () => ctrl.abort()
  i.signal?.addEventListener('abort', onAbort)
  const timer = setTimeout(() => ctrl.abort(), (i.timeoutS && i.timeoutS > 0 ? i.timeoutS : DEFAULT_TIMEOUT_S) * 1000)
  const startedAt = Date.now()
  const name = nodeToolName(node)
  try {
    const ctx = await nodeContext(run, l, node, contact, new Date(), ctrl.signal, { [TOOL_ARGS_KEY]: args })
    const call = i.callId ? ((await outreachPool().query(`SELECT * FROM outreach_calls WHERE id = $1`, [i.callId])).rows[0] as OutreachCall | undefined) : undefined
    if (call && !call.ended_at) ctx.liveCall = call
    const res = asToolResult(await execute(ctx, spec))
    await runLog(run, {
      level: res.ok ? 'info' : 'warn',
      kind: 'node',
      nodeId: node.id,
      message: res.ok ? `Tool ${name} ran` : `Tool ${name} failed: ${res.error}`,
      data: { tool: name, args, ok: res.ok, ...(res.error ? { error: res.error } : {}) },
      durationMs: Date.now() - startedAt,
    })
    return res
  } catch (e) {
    return { ok: false, error: ctrl.signal.aborted ? 'timeout' : `failed: ${(e as Error)?.message ?? e}` }
  } finally {
    clearTimeout(timer)
    i.signal?.removeEventListener('abort', onAbort)
  }
}
