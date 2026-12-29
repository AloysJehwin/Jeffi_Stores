import { outreachPool } from '../../db'
import { DEFAULT_DAYS, hhmmToMinutes, nextBusinessTime } from './hours'
import { errText } from './shared'
import type { NodeExecutor } from './types'

const DAY_MS = 86_400_000
const EVENT_NAME = /^[A-Za-z0-9_.-]{1,60}$/
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

// An earlier run counts as contact only while it goes on, or when something reached the person as it ran: a call (one that
// rang out too) or a WhatsApp or SMS. A run that ended before the first of them (not cleared for DND, refused) does not.
const REACHED = `(r.finished_at IS NULL
    OR EXISTS (SELECT 1 FROM outreach_calls c WHERE c.workflow_run_id = r.id)
    OR EXISTS (SELECT 1 FROM outreach_messages m WHERE m.workflow_run_id = r.id AND m.direction = 'out')
    OR ($8::uuid IS NOT NULL AND (
      EXISTS (SELECT 1 FROM outreach_calls c WHERE c.contact_id = $8 AND c.created_at BETWEEN r.started_at AND r.finished_at)
      OR EXISTS (SELECT 1 FROM outreach_messages m WHERE m.contact_id = $8 AND m.direction = 'out' AND m.created_at BETWEEN r.started_at AND r.finished_at)
      OR EXISTS (SELECT 1 FROM outreach_events e WHERE e.contact_id = $8 AND e.kind = 'sms_out' AND e.created_at BETWEEN r.started_at AND r.finished_at))))`
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Once per contact in a window (Remove Duplicates across runs; the node was 'flow.dedupe' before it, so both count). A run that came through "first" earlier (this workflow, this node, this contact, same
 * key, inside the window) makes this one a "repeat", if it reached the person (REACHED). It reads the earlier runs' steps and
 * what went out, so nothing new is stored. Test runs only count against test runs, so trying a workflow never uses up a real
 * contact's turn.
 */
export const flowDedupe: NodeExecutor = {
  async execute(ctx) {
    const raw = Number(ctx.config.window)
    const days = Number.isFinite(raw) && raw >= 0 ? raw : 30
    const key = String(ctx.config.key ?? '').trim().slice(0, 200) || ctx.workflow.id
    const subject = ctx.run.subject_id ?? ctx.run.id
    // A dry run never counts (and is never counted): it always comes through as the first.
    if (ctx.run.is_dry || ctx.dry) return { kind: 'next', port: 'first', output: { key, windowDays: days, first: true, dry: true } }
    // Nor does a test number: it can go through again and again.
    if (ctx.testRecipient) return { kind: 'next', port: 'first', output: { key, windowDays: days, first: true, testNumber: true } }
    const since = days > 0 ? new Date(ctx.now.getTime() - days * DAY_MS) : null
    try {
      const r = await outreachPool().query(
        `SELECT s.started_at FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id
          WHERE r.workflow_id = $1 AND r.subject_id = $2 AND s.node_id = $3 AND s.node_type IN ('flow.dedupe', 'data.remove_duplicates')
            AND NOT r.is_dry AND s.port = 'first' AND s.output->>'key' = $4 AND s.run_id <> $5 AND (r.source = 'test') = $6
            AND ($7::timestamptz IS NULL OR s.started_at >= $7) AND ${REACHED}
          ORDER BY s.started_at DESC LIMIT 1`,
        [ctx.workflow.id, subject, ctx.node.id, key, ctx.run.id, ctx.run.source === 'test', since, UUID.test(ctx.contact?.id ?? '') ? ctx.contact.id : null]
      )
      const last = r.rows?.[0]?.started_at
      if (last) return { kind: 'next', port: 'repeat', output: { key, windowDays: days, first: false, lastAt: last instanceof Date ? last.toISOString() : String(last) } }
      return { kind: 'next', port: 'first', output: { key, windowDays: days, first: true } }
    } catch (e) {
      // Not knowing is not "first": a repeat holds back a possible second message to the same person.
      return { kind: 'next', port: 'repeat', output: { key, windowDays: days, first: false, error: errText(e) } }
    }
  },
}

/** Inside the hours the run goes straight on; outside it waits for the next opening (the engine holds a 'delay'). */
export const flowBusinessHours: NodeExecutor = {
  async execute(ctx) {
    const days = Array.isArray(ctx.config.days) ? (ctx.config.days as unknown[]).filter((d): d is string => typeof d === 'string') : [...DEFAULT_DAYS]
    const start = hhmmToMinutes(ctx.config.start ?? '10:00')
    const end = hhmmToMinutes(ctx.config.end ?? '19:00')
    if (start === null || end === null || end <= start) return { kind: 'fail', error: 'invalid_hours' }
    const until = nextBusinessTime(ctx.now, days, start, end)
    if (!until) return { kind: 'fail', error: 'no_business_days' }
    return { kind: 'delay', until: until.toISOString() }
  },
}

/**
 * Raises a custom event for this run's subject (or just the run when it has none). Runs of the same contact waiting on that name (Wait for event, Wait for the
 * first of several) resume from it; this run is not waiting, so it never answers itself.
 */
export const eventEmit: NodeExecutor = {
  async execute(ctx) {
    const name = String(ctx.config.name ?? '').trim()
    if (!EVENT_NAME.test(name)) return { kind: 'fail', error: 'invalid_event_name' }
    const given = ctx.config.data && typeof ctx.config.data === 'object' && !Array.isArray(ctx.config.data) ? (ctx.config.data as Record<string, unknown>) : {}
    const data: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(given)) if (k.trim() && !BLOCKED_KEYS.has(k.trim())) data[k.trim()] = v
    try {
      const { emitWorkflowEvent } = await import('../engine')
      const subjectId = ctx.run.subject_id ?? (ctx.contact.id || null)
      const r = await emitWorkflowEvent(
        subjectId
          ? { kind: 'custom', subjectType: 'contact', subjectId, data: { ...data, name, fromRunId: ctx.run.id } }
          : { kind: 'custom', subjectType: 'none', subjectId: null, data: { ...data, name, fromRunId: ctx.run.id, runId: ctx.run.id } }
      )
      return { kind: 'next', port: 'out', output: { name, emitted: true, resumed: r.resumed } }
    } catch (e) {
      return { kind: 'next', port: 'out', output: { name, emitted: false, resumed: 0, error: errText(e) } }
    }
  },
}
