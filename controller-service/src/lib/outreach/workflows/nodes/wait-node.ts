import { WAIT_RESUME_EVENTS } from '../node-manifest/wait'
import type { WorkflowEventKind } from '../types'
import { isPlainObject, newResumeToken, resumeUrl } from '../webhooks'
import { DEFAULT_DAYS, hhmmToMinutes, nextBusinessTime } from './hours'
import { at, minutesOf } from './shared'
import { nextTimeOfDay, parseWhen, UNIT_MS } from './time'
import type { NodeContext, NodeExecutor } from './types'
import { failureBeforePark, heardFailure, MESSAGE_FAILED } from './undelivered'
import { inCallingHours } from './wait'

// Wait (n8n): one node, one exit. How it resumes is a setting; the item it passes on says what woke it (`resumedBy`):
// 'timer', 'webhook', 'timeout', or the event's own name. Route on it with a Switch.

const ALLOWED = new Set<string>(WAIT_RESUME_EVENTS.map(e => e.value))
const TIMER_MODES = new Set(['interval', 'time', 'date', 'business_hours'])

/** The events an "on events" wait listens for, as picked. */
export const listenedEvents = (config: Record<string, unknown>): WorkflowEventKind[] =>
  [...new Set(Array.isArray(config.events) ? (config.events as unknown[]).filter((v): v is WorkflowEventKind => typeof v === 'string' && ALLOWED.has(v)) : [])]

/** A timer is a wait on a custom event nothing raises, so its timeout is the wake-up and the item can say `resumedBy`. */
const timerName = (ctx: NodeContext) => `__timer:${ctx.node.id}`

const timeoutAt = (ctx: NodeContext): string | null => {
  const m = minutesOf(ctx.config.timeoutMinutes, 1440)
  return m > 0 ? at(ctx.now, m).toISOString() : null
}

async function untilOf(ctx: NodeContext): Promise<Date | { error: string }> {
  const mode = String(ctx.config.resume ?? 'interval')
  if (mode === 'time') return nextTimeOfDay(ctx.now, String(ctx.config.time ?? '')) ?? { error: 'invalid_time' }
  if (mode === 'date') return parseWhen(ctx.config.date) ?? { error: 'invalid_date' }
  if (mode === 'business_hours') {
    const days = Array.isArray(ctx.config.days) ? (ctx.config.days as unknown[]).filter((d): d is string => typeof d === 'string') : [...DEFAULT_DAYS]
    const start = hhmmToMinutes(ctx.config.start ?? '10:00')
    const end = hhmmToMinutes(ctx.config.end ?? '19:00')
    if (start === null || end === null || end <= start) return { error: 'invalid_hours' }
    return nextBusinessTime(ctx.now, days, start, end) ?? { error: 'no_business_days' }
  }
  const unit = UNIT_MS[String(ctx.config.unit ?? 'minutes')] ?? UNIT_MS.minutes
  const ms = minutesOf(ctx.config.amount, 1) * unit
  return inCallingHours(ctx, new Date(ctx.now.getTime() + ms))
}

export const flowWait: NodeExecutor = {
  async execute(ctx) {
    const mode = String(ctx.config.resume ?? 'interval')
    if (TIMER_MODES.has(mode)) {
      const until = await untilOf(ctx)
      if ('error' in until) return { kind: 'fail', error: until.error }
      // Nothing to wait for (open hours, a time already past, no amount): the run goes straight on.
      if (until.getTime() <= ctx.now.getTime()) return { kind: 'next', port: 'out', output: { resumedBy: 'timer', resumedAt: ctx.now.toISOString() } }
      return { kind: 'wait', wait: { event: 'custom', match: { name: timerName(ctx) }, timeoutAt: until.toISOString() }, output: { until: until.toISOString() } }
    }
    if (mode === 'webhook') {
      const token = newResumeToken()
      return { kind: 'wait', wait: { event: 'webhook', match: { token }, timeoutAt: timeoutAt(ctx) }, output: { resumeUrl: resumeUrl(token), token } }
    }
    if (mode === 'events') {
      const events = listenedEvents(ctx.config)
      if (!events.length) return { kind: 'fail', error: 'no_events' }
      if (events.includes('custom') && !String(ctx.config.name ?? '').trim()) return { kind: 'fail', error: 'no_event_name' }
      if (!events.includes(MESSAGE_FAILED)) return { kind: 'wait', wait: { event: events[0], events, match: {}, timeoutAt: timeoutAt(ctx) }, output: { events } }
      // A message of ours that failed before the run got here wakes the wait at once.
      const { early, keep } = await failureBeforePark(ctx)
      if (early) return { kind: 'next', port: 'out', output: { ...early, event: MESSAGE_FAILED, resumedBy: MESSAGE_FAILED, resumedAt: ctx.now.toISOString() } }
      return { kind: 'wait', wait: { event: events[0], events, match: {}, timeoutAt: timeoutAt(ctx) }, output: { events, ...keep } }
    }
    return { kind: 'fail', error: 'invalid_resume' }
  },
  resume(ctx, event) {
    const mode = String(ctx.config.resume ?? 'interval')
    const resumedAt = ctx.now.toISOString()
    if (event === 'timeout') return { port: 'out', output: TIMER_MODES.has(mode) ? { resumedBy: 'timer', resumedAt } : { resumedBy: 'timeout', resumedAt, timedOut: true } }
    if (mode === 'webhook') {
      const body = event.data.body
      return { port: 'out', output: { ...(isPlainObject(body) ? body : {}), body: body ?? null, headers: isPlainObject(event.data.headers) ? event.data.headers : {}, resumedBy: 'webhook', resumedAt } }
    }
    const events = listenedEvents(ctx.config)
    if (!events.includes(event.kind)) return { keepWaiting: true }
    if (event.kind === 'custom' && String(event.data.name ?? '') !== String(ctx.config.name ?? '').trim()) return { keepWaiting: true }
    if (event.kind === MESSAGE_FAILED) {
      // Only a message of this run (or of no run, like the call agent's) counts, and only once.
      const failed = heardFailure(ctx, event.data ?? {})
      return failed ? { port: 'out', output: { ...failed, event: event.kind, resumedBy: event.kind, resumedAt } } : { keepWaiting: true }
    }
    return { port: 'out', output: { ...event.data, event: event.kind, resumedBy: event.kind, resumedAt } }
  },
}
