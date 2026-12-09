import { callCallback, callLast, waitCallEvent } from './call-steps'
import { answerCall } from './phone-call'
import type { NodeExecutor } from './types'

// Call Flow (WORKFLOW_N8N_NODES.md §3): the steps around a call, one operation each. Every operation is an old executor, so a run
// parked on the old node resumes through the same code.

const RAISE_ONLY = { kind: 'fail' as const, error: 'Raise a call event works only as a tool of the AI Agent on a live call' }

/** The executor an operation runs; an empty operation is the first one. */
const OPERATIONS: Record<string, NodeExecutor> = {
  answer: answerCall,
  last: callLast,
  wait_event: waitCallEvent,
  callback: callCallback,
  raise_event: { execute: async () => RAISE_ONLY },
}

const pick = (operation: unknown): NodeExecutor | null => OPERATIONS[typeof operation === 'string' && operation ? operation : 'answer'] ?? null

export const callFlow: NodeExecutor = {
  async execute(ctx) {
    const ex = pick(ctx.config.operation)
    return ex ? ex.execute(ctx) : { kind: 'fail', error: `Unknown call flow operation: ${String(ctx.config.operation).slice(0, 40)}` }
  },
  async resume(ctx, event) {
    const ex = pick(ctx.config.operation)
    if (ex?.resume) return ex.resume(ctx, event)
    return { port: 'out' }
  },
}
