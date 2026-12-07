import { outreachPool } from '../../db'
import { at, errText, minutesOf } from './shared'
import type { NodeExecutor } from './types'
import { callTrace } from './voice'
import { inCallingHours } from './wait'

// Small call steps (docs/plans/WORKFLOW_ASYNC_TOOLS_AND_CALL_EVENTS.md): a branch that runs while the call goes on, the
// call-back wait before the next call, and the last call's facts for a call in another run.

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

async function callEnded(callId: string): Promise<boolean> {
  const r = await outreachPool().query(`SELECT ended_at FROM outreach_calls WHERE id = $1`, [callId])
  return !!r.rows[0]?.ended_at
}

/** Parks on the run's call.event (by name) or the end of its call. */
export const waitCallEvent: NodeExecutor = {
  async execute(ctx) {
    // Back here in a loop: the call it last heard from may have ended while the steps after it ran.
    const prev = str(record(ctx.run.context?.nodes?.[ctx.node.id]).callId)
    if (prev && (await callEnded(prev).catch(() => false))) return { kind: 'next', port: 'ended', output: { callId: prev, ended: true } }
    return {
      kind: 'wait',
      wait: { event: 'call.event', events: ['call.ended'], match: { runId: ctx.run.id }, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 60)).toISOString() },
    }
  },
  resume(ctx, event) {
    if (event === 'timeout') return { port: 'timeout', output: { timedOut: true } }
    const d = event.data
    const callId = str(d.callId) || null
    if (event.kind === 'call.ended') return { port: 'ended', output: { callId, ended: true, outcome: d.outcome ?? null } }
    const want = str(ctx.config.name)
    if (want && str(d.name) !== want) return { keepWaiting: true }
    return { port: 'event', output: { name: str(d.name), data: record(d.data), callId } }
  },
}

/** Holds the run until the time the lead asked for (capped), else N minutes; inside calling hours when asked. */
export const callCallback: NodeExecutor = {
  async execute(ctx) {
    const now = ctx.now.getTime()
    const asked = Date.parse(str(ctx.config.at))
    const capH = Number(ctx.config.maxHours) > 0 ? Number(ctx.config.maxHours) : 72
    const want = Number.isFinite(asked) && asked > now ? new Date(Math.min(asked, now + capH * 3_600_000)) : at(ctx.now, minutesOf(ctx.config.minutes, 15))
    const until = await inCallingHours(ctx, want)
    return { kind: 'delay', until: until.toISOString() }
  },
}

/** The contact's latest call (or this run's), with what callTrace reads from it. */
export const callLast: NodeExecutor = {
  async execute(ctx) {
    const days = Number(ctx.config.days) > 0 ? Math.min(Number(ctx.config.days), 365) : 30
    const since = new Date(ctx.now.getTime() - days * 86_400_000)
    const runOnly = ctx.config.scope === 'run'
    let row: Record<string, any> | undefined
    try {
      const r = await outreachPool().query(
        `SELECT id, created_at, status, outcome, answered_at FROM outreach_calls
          WHERE contact_id = $1 AND created_at >= $2 ${runOnly ? 'AND workflow_run_id = $3' : ''}
          ORDER BY created_at DESC LIMIT 1`,
        runOnly ? [ctx.contact.id, since, ctx.run.id] : [ctx.contact.id, since]
      )
      row = r.rows[0]
    } catch (e) {
      return { kind: 'next', port: 'none', output: { found: false, error: errText(e) } }
    }
    if (!row) return { kind: 'next', port: 'none', output: { found: false } }
    return {
      kind: 'next',
      port: 'found',
      output: {
        at: new Date(row.created_at).toISOString(),
        answered: !!row.answered_at && row.status !== 'voicemail',
        status: row.status ?? null,
        outcome: row.outcome ?? null,
        ...(await callTrace(String(row.id), {})),
      },
    }
  },
}
