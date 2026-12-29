import { outreachPool } from '../../db'
import { at, errText, minutesOf } from './shared'
import type { NodeContext, NodeExecutor } from './types'
import { callTrace } from './voice'
import { inCallingHours } from './wait'

// Small call steps (infra/docs/plans/WORKFLOW_ASYNC_TOOLS_AND_CALL_EVENTS.md): a branch that runs while the call goes on, the
// call-back wait before the next call, and the last call's facts for a call in another run.

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** An event the call raised while this branch was busy with an earlier one waits in the inbox, unmatched; the wait takes the oldest now. */
async function bufferedEvent(ctx: NodeContext, since: string): Promise<Record<string, unknown> | null> {
  try {
    const r = await outreachPool().query(
      `UPDATE workflow_events SET status = 'delivered', run_id = $2::uuid, delivered_at = $5
        WHERE id = (SELECT id FROM workflow_events
                     WHERE kind = 'call.event' AND subject_type = 'contact' AND subject_id = $1::text AND status = 'unmatched' AND next_attempt_at > $5
                       AND data->>'runId' = $3::text AND ($6::text = '' OR data->>'name' = $6::text) AND created_at >= $4
                     ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING data`,
      [ctx.contact.id, ctx.run.id, ctx.run.id, since, ctx.now, str(ctx.config.name)]
    )
    const d = r?.rows?.[0]?.data
    return d && typeof d === 'object' ? (d as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * The end of this run's call with them, when it was told while a step of this branch ran. Read from the inbox, as the wait would have
 * heard it: a call that is rung back never tells one, and an end still being settled reaches the wait itself.
 */
async function endedSince(ctx: NodeContext, since: string): Promise<string | null> {
  try {
    const r = await outreachPool().query(
      `SELECT data->>'callId' AS id FROM workflow_events
        WHERE kind = 'call.ended' AND subject_type = 'contact' AND subject_id = $1::text AND data->>'runId' = $2::text AND created_at >= $3
          AND NOT EXISTS (SELECT 1 FROM outreach_calls o WHERE o.workflow_run_id = $2::uuid AND o.contact_id::text = $1::text AND o.ended_at IS NULL)
        ORDER BY workflow_events.id DESC LIMIT 1`,
      [ctx.contact.id, ctx.run.id, since]
    )
    return r?.rows?.[0]?.id ? String(r.rows[0].id) : null
  } catch {
    return null
  }
}

/** When this wait first began, kept through every pass of a loop so a call that ended before it is never its "end". */
const startedAt = (ctx: NodeContext): string => str(record(ctx.run.context?.nodes?.[ctx.node.id]).startedAt) || ctx.now.toISOString()

/** Parks on the run's call.event (by name) or the end of its call. Back in a loop, it first takes what arrived while its steps ran. */
export const waitCallEvent: NodeExecutor = {
  async execute(ctx) {
    const since = startedAt(ctx)
    const early = await bufferedEvent(ctx, since)
    if (early) return { kind: 'next', port: 'event', output: { name: str(early.name), data: record(early.data), callId: str(early.callId) || null, startedAt: since } }
    const ended = await endedSince(ctx, since)
    if (ended) return { kind: 'next', port: 'ended', output: { callId: ended, ended: true, startedAt: since } }
    return {
      kind: 'wait',
      wait: { event: 'call.event', events: ['call.ended'], match: { runId: ctx.run.id }, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 60)).toISOString() },
      output: { startedAt: since },
    }
  },
  resume(ctx, event) {
    const since = startedAt(ctx)
    if (event === 'timeout') return { port: 'timeout', output: { timedOut: true, startedAt: since } }
    const d = event.data
    const callId = str(d.callId) || null
    if (event.kind === 'call.ended') return { port: 'ended', output: { callId, ended: true, outcome: d.outcome ?? null, startedAt: since } }
    const want = str(ctx.config.name)
    if (want && str(d.name) !== want) return { keepWaiting: true }
    return { port: 'event', output: { name: str(d.name), data: record(d.data), callId, startedAt: since } }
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

// The call row only holds the few outcomes its CHECK allows; what the agent recorded with setOutcome lives on the job. These are the node's own closings.
const NODE_CLOSINGS = new Set(['call_ended', 'unreachable', 'no_outcome'])
const agentOutcome = (v: unknown): string | null => (typeof v === 'string' && v && !NODE_CLOSINGS.has(v) ? v : null)

/** The contact's latest call (or this run's), with what callTrace reads from it. */
export const callLast: NodeExecutor = {
  async execute(ctx) {
    const days = Number(ctx.config.days) > 0 ? Math.min(Number(ctx.config.days), 365) : 30
    const since = new Date(ctx.now.getTime() - days * 86_400_000)
    const runOnly = ctx.config.scope === 'run'
    let row: Record<string, any> | undefined
    try {
      const r = await outreachPool().query(
        `SELECT c.id, c.created_at, c.status, c.outcome, c.answered_at,
                (SELECT j.outcome FROM outreach_jobs j WHERE j.contact_id = c.contact_id AND starts_with(j.source_ref, 'workflow:' || c.workflow_run_id::text || ':' || c.workflow_node_id || ':')
                  ORDER BY j.created_at DESC LIMIT 1) AS job_outcome
           FROM outreach_calls c
          WHERE c.contact_id = $1 AND c.created_at >= $2 ${runOnly ? 'AND c.workflow_run_id = $3' : ''}
          ORDER BY c.created_at DESC LIMIT 1`,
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
        outcome: agentOutcome(row.job_outcome) ?? row.outcome ?? null,
        ...(await callTrace(String(row.id), {})),
      },
    }
  },
}
