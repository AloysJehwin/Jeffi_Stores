import { saveCallFlags } from '../../call-flags'
import { pickFlags } from '../../flags'
import { attachedAgent } from '../attach'
import { isKeepWaiting, isReWait, type NodeContext, type NodeExecutor, type ResumeResult } from './types'
import { callAnswer } from './inbound'
import { actorOf } from './shared'
import { callOutput, outcomeValues, structuredOf } from './structured'
import { callPlace } from './voice'

// Phone Call and Call Flow's Answer call (WORKFLOW_N8N_NODES.md §3): the old call executors, behind one exit and one item
// { status, durationSec, transcript, summary, output }. The call, its job and its wait are the old ones, so a parked run resumes the same way.

const FAILURES = ['failed', 'busy', 'no_answer', 'voicemail']

/** The context the old executors read: when the AI Agent's Structured Output declares `outcome` values the call runs in outcomes mode with them. */
export function legacyCall(ctx: NodeContext): NodeContext {
  const agent = attachedAgent(ctx.graph, ctx.node.id)
  const values = agent ? outcomeValues(structuredOf(ctx.graph, agent.id)) : []
  if (!values.length) return ctx
  return { ...ctx, config: { ...ctx.config, exits: 'outcomes', outcomes: values } }
}

/** How the call went, in one word. */
const statusOf = (o: Record<string, unknown>): string => {
  if (o.timedOut === true) return 'timeout'
  const s = String(o.status ?? '')
  if (FAILURES.includes(s)) return s
  return o.answered === true ? 'answered' : 'no_answer'
}

/** The item a finished call puts out: the old output, plus status, durationSec and the Structured Output's fields. Its flags are kept on the call and its contact. */
async function item(ctx: NodeContext, o: Record<string, unknown>): Promise<Record<string, unknown>> {
  const agent = attachedAgent(ctx.graph, ctx.node.id)
  const spec = agent ? structuredOf(ctx.graph, agent.id) : null
  const status = statusOf(o)
  const summary = typeof o.summary === 'string' && o.summary ? o.summary : null
  const output = await callOutput(
    spec,
    { outcome: typeof o.outcome === 'string' && o.outcome ? o.outcome : null, callbackAt: typeof o.callbackAt === 'string' && o.callbackAt ? o.callbackAt : null },
    status === 'answered' ? String(o.transcriptText ?? '') : '',
    summary
  )
  if (spec && status === 'answered' && typeof o.callId === 'string' && !(ctx.dry ?? ctx.run.is_dry)) await saveCallFlags(o.callId, pickFlags(spec.fields, output), actorOf(ctx))
  return { ...o, status, durationSec: typeof o.duration === 'number' ? o.duration : 0, transcript: Array.isArray(o.transcript) ? o.transcript : [], summary, output }
}

/** An old call executor as one with a single exit "out" and the item above. */
export function asItem(inner: NodeExecutor): NodeExecutor {
  return {
    async execute(ctx) {
      const r = await inner.execute(legacyCall(ctx))
      // A failure before the call is dialled takes the old "failed" exit; here it is a status.
      if (r.kind === 'next') return { ...r, port: 'out', output: await item(ctx, { ...(r.output ?? {}), status: 'failed' }) }
      return r
    },
    async resume(ctx, event) {
      const r = await inner.resume!(legacyCall(ctx), event)
      if (isKeepWaiting(r) || isReWait(r)) return r
      const done = r as ResumeResult
      return { ...done, port: 'out', output: await item(ctx, { ...(done.output ?? {}), ...(event === 'timeout' ? { timedOut: true } : {}) }) }
    },
    // Never dialled: a failed call on "out", as for a refused dial.
    gaveUp: async (ctx, error) => ({ kind: 'next', port: 'out', output: await item(ctx, { status: 'failed', error }) }),
  }
}

const TOOL_ONLY = { kind: 'fail' as const, error: 'End call and Switch language work only as a tool of the AI Agent on a live call' }

const place = asItem(callPlace)

/** Phone Call: Place call dials and waits for the call to end; End call and Switch language are the agent's tools on a live call. */
export const phoneCall: NodeExecutor = {
  execute: ctx => (ctx.config.operation === 'end' || ctx.config.operation === 'switch_language' ? Promise.resolve(TOOL_ONLY) : place.execute(ctx)),
  resume: (ctx, event) => place.resume!(ctx, event),
  gaveUp: (ctx, error) => place.gaveUp!(ctx, error),
}

/** The Answer call operation of Call Flow. */
export const answerCall = asItem(callAnswer)
