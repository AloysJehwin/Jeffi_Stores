import { outreachPool } from '../db'
import { triggersOfType } from './graph'
import { bodyOf, GMAIL_API, summaryOf } from './nodes/gmail'
import { CALENDAR_API, calendarId, eventOut } from './nodes/calendar'
import { googleSession } from './nodes/google-client'
import { SCOPES } from './nodes/google-token'
import { startRun } from './runs'
import type { WorkflowGraph } from './types'

// The Gmail and Calendar triggers poll. A worker phase (every 5 minutes) reads each active workflow's trigger and starts a run per new
// message or event, with no subject. A run's source_ref is the message or event, so a repeat poll starts nobody twice; the retention
// of runs is longer than the one-day look-back, so an old message is never offered again.

const LOOKBACK = '1d'
const DAY = 86_400_000
const PER_WORKFLOW = 10
const log = (m: string, e: unknown) => console.error(`[workflow] ${m}:`, (e as Error)?.message)

export interface GooglePollResult {
  workflows: number
  started: number
  failed: number
}

interface Row {
  id: string
  graph: WorkflowGraph
}

async function known(workflowId: string, refs: string[]): Promise<Set<string>> {
  if (!refs.length) return new Set()
  const r = await outreachPool().query(`SELECT source_ref FROM workflow_runs WHERE workflow_id = $1 AND source_ref = ANY($2::text[])`, [workflowId, refs])
  return new Set<string>((r.rows ?? []).map((x: { source_ref: string }) => x.source_ref))
}

async function start(workflowId: string, sourceRef: string, data: Record<string, unknown>, startNodeId: string): Promise<boolean> {
  const r = await startRun({ workflowId, startNodeId, subject: { type: 'none' }, source: 'event', sourceRef, triggerData: data, advance: false })
  return 'run' in r
}

/** New mail matching the trigger's query: oldest first, at most PER_WORKFLOW per poll (the rest next time). */
async function pollGmail(now: Date, workflowId: string, trigger: { id: string; config: Record<string, unknown> }): Promise<number> {
  const query = (typeof trigger.config.query === 'string' && trigger.config.query.trim()) || 'in:inbox is:unread'
  const secrets: string[] = []
  const g = await googleSession(trigger.config.connectionId, [SCOPES.gmailRead], { now, secrets })
  const list = await g.call('GET', `${GMAIL_API}/messages?${new URLSearchParams({ q: `(${query.slice(0, 400)}) newer_than:${LOOKBACK}`, maxResults: '25' }).toString()}`)
  const ids: string[] = (Array.isArray(list.messages) ? list.messages : []).map((m: { id: string }) => m.id)
  const seen = await known(workflowId, ids.map(id => `gmail:${trigger.id}:${id}`))
  let started = 0
  for (const id of ids.filter(id => !seen.has(`gmail:${trigger.id}:${id}`)).reverse().slice(0, PER_WORKFLOW)) {
    const m = await g.call('GET', `${GMAIL_API}/messages/${encodeURIComponent(id)}?format=full`, undefined, { maxAnswer: 512 * 1024 })
    const { text, attachments } = bodyOf(m.payload)
    if (await start(workflowId, `gmail:${trigger.id}:${id}`, { ...summaryOf(m), text, attachments }, trigger.id)) started++
  }
  return started
}

/** Events starting within `minutesBefore` minutes, or events created in the last day. */
async function pollCalendar(now: Date, workflowId: string, trigger: { id: string; config: Record<string, unknown> }): Promise<number> {
  const cal = calendarId(trigger.config.calendarId)
  const soon = trigger.config.mode !== 'new_event'
  const secrets: string[] = []
  const g = await googleSession(trigger.config.connectionId, [SCOPES.calendarEventsRead], { now, secrets })
  const mins = Number(trigger.config.minutesBefore)
  const window = Number.isFinite(mins) && mins > 0 ? Math.min(mins, 1440) : 15
  const q = new URLSearchParams(
    soon
      ? { timeMin: now.toISOString(), timeMax: new Date(now.getTime() + window * 60_000).toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '50' }
      : { updatedMin: new Date(now.getTime() - DAY).toISOString(), singleEvents: 'false', orderBy: 'updated', maxResults: '50' }
  )
  const r = await g.call('GET', `${CALENDAR_API}/calendars/${encodeURIComponent(cal)}/events?${q.toString()}`, undefined, { maxAnswer: 256 * 1024 })
  const items = ((Array.isArray(r.items) ? r.items : []) as { id?: string; status?: string; created?: string; start?: { dateTime?: string; date?: string } }[]).filter(e => e.id && e.status !== 'cancelled')
  const rows = items
    .filter(e => (soon ? !!e.start?.dateTime : Date.parse(e.created ?? '') >= now.getTime() - DAY))
    .map(e => ({ e, ref: soon ? `cal:soon:${trigger.id}:${e.id}:${e.start?.dateTime}` : `cal:new:${trigger.id}:${e.id}` }))
  const seen = await known(workflowId, rows.map(x => x.ref))
  let started = 0
  for (const { e, ref } of rows.filter(x => !seen.has(x.ref)).slice(0, PER_WORKFLOW)) {
    if (await start(workflowId, ref, { ...eventOut(e), calendarId: cal }, trigger.id)) started++
  }
  return started
}

/** The worker phase: one poll per active workflow whose trigger is a Gmail or Calendar one. Never throws. */
export async function pollGoogleTriggers(now: Date = new Date(), ctx?: { stop(): boolean }): Promise<GooglePollResult> {
  const out: GooglePollResult = { workflows: 0, started: 0, failed: 0 }
  let rows: Row[] = []
  try {
    const r = await outreachPool().query(
      `SELECT w.id, v.graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id
        WHERE w.scope = 'outreach' AND w.status = 'active' AND w.archived_at IS NULL
          AND (v.graph->'nodes' @> '[{"type": "trigger.gmail"}]'::jsonb OR v.graph->'nodes' @> '[{"type": "trigger.calendar"}]'::jsonb) LIMIT 50`
    )
    rows = (r.rows ?? []) as Row[]
  } catch (e) {
    log('google poll could not list workflows', e)
    return out
  }
  for (const row of rows) {
    if (ctx?.stop()) break
    const triggers = [...triggersOfType(row.graph, 'trigger.gmail'), ...triggersOfType(row.graph, 'trigger.calendar')]
    if (!triggers.length) continue
    out.workflows++
    for (const trigger of triggers) {
      try {
        const config = (trigger.config ?? {}) as Record<string, unknown>
        out.started += trigger.type === 'trigger.gmail' ? await pollGmail(now, row.id, { id: trigger.id, config }) : await pollCalendar(now, row.id, { id: trigger.id, config })
      } catch (e) {
        out.failed++
        log(`google poll of ${row.id} failed`, e)
      }
    }
  }
  return out
}
