import { outreachPool } from '../db'
import { triggerNode } from './graph'
import { startRun } from './runs'
import type { PhaseCtx } from './worker'

// trigger.schedule: every N minutes or hours, daily or weekly at a time, or a 5-field cron expression, in a time zone
// (India by default, no DST there; other zones are read through Intl). workflow_schedules holds each active schedule's next
// fire time; fireDueSchedules (a worker phase) claims due rows with FOR UPDATE SKIP LOCKED, starts the run once per fire
// (source_ref sched:<node>:<fire time>) and moves to the next future slot, so downtime fires once, not once per missed slot.

export const DEFAULT_TZ = 'Asia/Kolkata'
export const SCHEDULE_MODES = ['interval', 'daily', 'weekly', 'cron'] as const
export type ScheduleMode = (typeof SCHEDULE_MODES)[number]

export interface ScheduleSpec {
  /** 'crons': an n8n Schedule Trigger, fires at the earliest of `crons`. */
  mode: ScheduleMode | 'crons'
  crons?: string[]
  /** interval: every `every` `unit`s. */
  every?: number
  unit?: 'minutes' | 'hours'
  /** daily and weekly: 'HH:MM' local time. */
  time?: string
  /** weekly: 0 (Sunday) to 6. */
  days?: number[]
  /** cron: minute hour day-of-month month day-of-week. */
  cron?: string
  /** A polling trigger: the fire reads the source and starts a run only when there is something new. */
  poll?: 'rss'
}

const MIN = 60_000
const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

// ---- time zones ----

const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' })
    formatters.set(tz, f)
  }
  return f
}

export function validTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim()) return false
  try {
    formatter(tz)
    return true
  } catch {
    return false
  }
}

interface Local {
  y: number
  mo: number
  d: number
  h: number
  mi: number
  dow: number
}

function localParts(at: Date, tz: string): Local {
  const p: Record<string, string> = {}
  for (const part of formatter(tz).formatToParts(at)) p[part.type] = part.value
  return { y: Number(p.year), mo: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute), dow: DAY_NAMES.indexOf(String(p.weekday).toLowerCase().slice(0, 3)) }
}

/** The instant whose wall clock in `tz` reads y-mo-d h:mi (two passes settle the offset; a gap in a DST zone lands just after it). */
function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, tz: string): Date {
  const wall = Date.UTC(y, mo - 1, d, h, mi)
  let guess = wall
  for (let i = 0; i < 2; i++) {
    const l = localParts(new Date(guess), tz)
    guess += wall - Date.UTC(l.y, l.mo - 1, l.d, l.h, l.mi)
  }
  return new Date(guess)
}

// ---- cron ----

export interface CronFields {
  minutes: number[]
  hours: number[]
  doms: number[]
  months: number[]
  dows: number[]
  /** A day-of-month or day-of-week that is not `*`: when both are, either matches (as cron does). */
  domStar: boolean
  dowStar: boolean
}

function parseField(text: string, min: number, max: number, names?: string[]): number[] | null {
  const out = new Set<number>()
  const num = (s: string): number | null => {
    if (names) {
      const i = names.indexOf(s.toLowerCase())
      if (i >= 0) return i + min
    }
    return /^\d{1,2}$/.test(s) ? Number(s) : null
  }
  for (const part of text.split(',')) {
    const [range, stepText] = part.split('/')
    if (part.split('/').length > 2) return null
    const step = stepText === undefined ? 1 : /^\d{1,3}$/.test(stepText) ? Number(stepText) : 0
    if (!step) return null
    let lo: number | null
    let hi: number | null
    if (range === '*') {
      lo = min
      hi = max
    } else if (range.includes('-')) {
      const [a, b, ...rest] = range.split('-')
      if (rest.length) return null
      lo = num(a)
      hi = num(b)
    } else {
      lo = num(range)
      hi = stepText === undefined ? lo : max
    }
    if (lo === null || hi === null || lo < min || hi > max || lo > hi) return null
    for (let v = lo; v <= hi; v += step) out.add(v)
  }
  return out.size ? [...out].sort((a, b) => a - b) : null
}

/** A 5-field cron expression, or null. Day-of-week 7 is Sunday. */
export function parseCron(expr: unknown): CronFields | null {
  if (typeof expr !== 'string') return null
  const f = expr.trim().split(/\s+/)
  if (f.length !== 5) return null
  const minutes = parseField(f[0], 0, 59)
  const hours = parseField(f[1], 0, 23)
  const doms = parseField(f[2], 1, 31)
  const months = parseField(f[3], 1, 12, ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'])
  const dowRaw = parseField(f[4], 0, 7, DAY_NAMES)
  if (!minutes || !hours || !doms || !months || !dowRaw) return null
  const dows = [...new Set(dowRaw.map(d => d % 7))].sort((a, b) => a - b)
  return { minutes, hours, doms, months, dows, domStar: f[2] === '*', dowStar: f[4] === '*' }
}

function cronDayMatches(c: CronFields, l: Local): boolean {
  if (!c.months.includes(l.mo)) return false
  const dom = c.doms.includes(l.d)
  const dow = c.dows.includes(l.dow)
  if (!c.domStar && !c.dowStar) return dom || dow
  return (c.domStar || dom) && (c.dowStar || dow)
}

// ---- next fire time ----

const parseTime = (v: unknown): { h: number; mi: number } | null => {
  const m = typeof v === 'string' ? v.trim().match(/^(\d{1,2}):(\d{2})$/) : null
  if (!m) return null
  const h = Number(m[1])
  const mi = Number(m[2])
  return h <= 23 && mi <= 59 ? { h, mi } : null
}

/** The first run of a day-based schedule after `after`: walks local days, picking the first slot that is later. */
function nextOnDays(after: Date, tz: string, slots: (l: Local) => { h: number; mi: number }[] | null): Date | null {
  const start = localParts(after, tz)
  for (let i = 0; i < 400; i++) {
    const day = new Date(Date.UTC(start.y, start.mo - 1, start.d + i, 12))
    const l: Local = { y: day.getUTCFullYear(), mo: day.getUTCMonth() + 1, d: day.getUTCDate(), h: 0, mi: 0, dow: day.getUTCDay() }
    const todays = slots(l)
    if (!todays) continue
    for (const s of todays) {
      const at = zonedToUtc(l.y, l.mo, l.d, s.h, s.mi, tz)
      if (at.getTime() > after.getTime()) return at
    }
  }
  return null
}

/** When the schedule fires after `after`; null for a spec that cannot (bad time, cron, zone). */
export function nextFireTime(spec: ScheduleSpec, tz: string, after: Date): Date | null {
  if (!validTimeZone(tz)) return null
  if (spec.mode === 'interval') {
    const every = Number(spec.every)
    if (!Number.isFinite(every) || every < 1) return null
    return new Date(after.getTime() + Math.floor(every) * (spec.unit === 'hours' ? 60 : 1) * MIN)
  }
  if (spec.mode === 'daily' || spec.mode === 'weekly') {
    const t = parseTime(spec.time)
    if (!t) return null
    const days = spec.mode === 'weekly' ? (Array.isArray(spec.days) ? spec.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6) : []) : null
    if (days && !days.length) return null
    return nextOnDays(after, tz, l => (days && !days.includes(l.dow) ? null : [t]))
  }
  if (spec.mode === 'cron') {
    const c = parseCron(spec.cron)
    if (!c) return null
    const slots = c.hours.flatMap(h => c.minutes.map(mi => ({ h, mi })))
    return nextOnDays(after, tz, l => (cronDayMatches(c, l) ? slots : null))
  }
  if (spec.mode === 'crons') {
    const times = (spec.crons ?? []).map(cron => nextFireTime({ mode: 'cron', cron }, tz, after)).filter((d): d is Date => !!d)
    return times.length ? new Date(Math.min(...times.map(d => d.getTime()))) : null
  }
  return null
}

/** n8n crons may carry seconds first; the scheduler works in minutes, so a seconds field is dropped (every-N-seconds fires each minute). */
export const minuteCron = (cron: string): string => {
  const f = cron.trim().split(/\s+/)
  return f.length === 6 ? f.slice(1).join(' ') : f.join(' ')
}

/** The spec of an n8n Schedule Trigger node (core.scheduleTrigger), or why it cannot fire. */
export async function itemsScheduleSpec(node: { config?: Record<string, unknown> }, tz: string): Promise<{ spec: ScheduleSpec; tz: string } | { error: string }> {
  const { scheduleRulesToCron } = await import('./items/nodes/triggers')
  const crons = [...new Set(scheduleRulesToCron(node.config?.rule).map(minuteCron))]
  const bad = crons.find(c => !parseCron(c))
  if (bad) return { error: `The cron expression "${bad}" needs 5 fields (6 with seconds)` }
  if (!crons.length) return { error: 'Add a trigger rule' }
  return { spec: { mode: 'crons', crons }, tz: validTimeZone(tz) ? tz : DEFAULT_TZ }
}

/** The poll times of an RSS Feed Trigger node, or why it cannot poll. */
export async function rssScheduleSpec(node: { config?: Record<string, unknown> }, tz: string): Promise<{ spec: ScheduleSpec; tz: string } | { error: string }> {
  const { pollTimesToCron, feedUrlOf } = await import('./items/nodes/triggers')
  if (!/^https?:\/\//i.test(feedUrlOf(node.config?.feedUrl))) return { error: 'Set the feed URL of the RSS Feed Trigger' }
  const crons = [...new Set(pollTimesToCron(node.config?.pollTimes).map(minuteCron))]
  const bad = crons.find(c => !parseCron(c))
  if (bad) return { error: `The cron expression "${bad}" needs 5 fields (6 with seconds)` }
  if (!crons.length) return { error: 'Add a poll time' }
  return { spec: { mode: 'crons', crons, poll: 'rss' }, tz: validTimeZone(tz) ? tz : DEFAULT_TZ }
}

// ---- the trigger's config ----

const WEEKDAYS: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 }

/** The spec and zone a trigger.schedule node's config describes, or why it does not. */
export function scheduleFromConfig(config: Record<string, unknown> | undefined): { spec: ScheduleSpec; tz: string } | { error: string } {
  const c = config ?? {}
  const mode = SCHEDULE_MODES.find(m => m === c.mode) ?? 'daily'
  const tz = typeof c.tz === 'string' && c.tz.trim() ? c.tz.trim() : DEFAULT_TZ
  if (!validTimeZone(tz)) return { error: `Unknown time zone ${tz}` }
  let spec: ScheduleSpec
  if (mode === 'interval') {
    const every = Math.floor(Number(c.every))
    const unit = c.unit === 'hours' ? 'hours' : 'minutes'
    if (!Number.isFinite(every) || every < 1 || every > (unit === 'hours' ? 168 : 10080)) return { error: 'Set how often it runs' }
    spec = { mode, every, unit }
  } else if (mode === 'cron') {
    if (!parseCron(c.cron)) return { error: 'The cron expression needs 5 fields: minute hour day month weekday' }
    spec = { mode, cron: String(c.cron).trim() }
  } else {
    if (!parseTime(c.time)) return { error: 'Set the time as HH:MM' }
    spec = { mode, time: String(c.time).trim() }
    if (mode === 'weekly') {
      const days = (Array.isArray(c.days) ? c.days : []).map(d => WEEKDAYS[String(d)]).filter((d): d is number => d !== undefined)
      if (!days.length) return { error: 'Pick at least one weekday' }
      spec.days = [...new Set(days)].sort((a, b) => a - b)
    }
  }
  return { spec, tz }
}

// ---- syncing and firing ----

/**
 * Makes workflow_schedules match the workflow: an active workflow whose published version starts with trigger.schedule has
 * one row (its next fire time kept while the spec is unchanged); anything else has none. Called on publish and status change.
 */
export async function syncSchedules(workflowId: string): Promise<{ active: boolean; error?: string }> {
  const db = outreachPool()
  const r = await db.query(
    `SELECT w.status, v.graph FROM workflows w LEFT JOIN workflow_versions v ON v.id = w.current_version_id WHERE w.id = $1 AND w.archived_at IS NULL`,
    [workflowId]
  )
  const row = r.rows[0]
  if (row?.graph?.engine === 'items') return syncItemsSchedules(workflowId, row.status === 'active' ? row.graph : null)
  const trigger = row?.status === 'active' && row.graph ? triggerNode(row.graph) : null
  const parsed = trigger?.type === 'trigger.schedule' ? scheduleFromConfig(trigger.config) : null
  if (!trigger || !parsed || 'error' in parsed) {
    await db.query(`DELETE FROM workflow_schedules WHERE workflow_id = $1`, [workflowId])
    return { active: false, ...(parsed && 'error' in parsed ? { error: parsed.error } : {}) }
  }
  const next = nextFireTime(parsed.spec, parsed.tz, new Date())
  if (!next) {
    await db.query(`DELETE FROM workflow_schedules WHERE workflow_id = $1`, [workflowId])
    return { active: false, error: 'No next fire time' }
  }
  await db.query(`DELETE FROM workflow_schedules WHERE workflow_id = $1 AND node_id <> $2`, [workflowId, trigger.id])
  await db.query(
    `INSERT INTO workflow_schedules (workflow_id, node_id, spec, tz, next_at, active) VALUES ($1, $2, $3::jsonb, $4, $5, true)
     ON CONFLICT (workflow_id, node_id) DO UPDATE SET spec = EXCLUDED.spec, tz = EXCLUDED.tz, active = true,
       next_at = CASE WHEN workflow_schedules.spec = EXCLUDED.spec AND workflow_schedules.tz = EXCLUDED.tz AND workflow_schedules.active THEN workflow_schedules.next_at ELSE EXCLUDED.next_at END`,
    [workflowId, trigger.id, JSON.stringify(parsed.spec), parsed.tz, next]
  )
  return { active: true }
}

/** An items graph may hold several Schedule Triggers (and legacy schedule triggers): one row per enabled node. */
async function syncItemsSchedules(workflowId: string, graph: { nodes: { id: string; type: string; disabled?: boolean; config?: Record<string, unknown> }[] } | null): Promise<{ active: boolean; error?: string }> {
  const db = outreachPool()
  const tzRow = await db.query(`SELECT settings FROM workflows WHERE id = $1`, [workflowId])
  const wfTz = typeof tzRow.rows[0]?.settings?.timezone === 'string' ? tzRow.rows[0].settings.timezone : DEFAULT_TZ
  const nodes = (graph?.nodes ?? []).filter(n => !n.disabled && (n.type === 'core.scheduleTrigger' || n.type === 'trigger.schedule' || n.type === 'core.rssFeedReadTrigger'))
  const keep: string[] = []
  let error: string | undefined
  const now = new Date()
  for (const n of nodes) {
    const parsed = n.type === 'core.scheduleTrigger' ? await itemsScheduleSpec(n, wfTz) : n.type === 'core.rssFeedReadTrigger' ? await rssScheduleSpec(n, wfTz) : scheduleFromConfig(n.config)
    if ('error' in parsed) {
      error ??= parsed.error
      continue
    }
    const next = nextFireTime(parsed.spec, parsed.tz, now)
    if (!next) continue
    keep.push(n.id)
    await db.query(
      `INSERT INTO workflow_schedules (workflow_id, node_id, spec, tz, next_at, active) VALUES ($1, $2, $3::jsonb, $4, $5, true)
       ON CONFLICT (workflow_id, node_id) DO UPDATE SET spec = EXCLUDED.spec, tz = EXCLUDED.tz, active = true,
         next_at = CASE WHEN workflow_schedules.spec = EXCLUDED.spec AND workflow_schedules.tz = EXCLUDED.tz AND workflow_schedules.active THEN workflow_schedules.next_at ELSE EXCLUDED.next_at END`,
      [workflowId, n.id, JSON.stringify(parsed.spec), parsed.tz, next]
    )
  }
  await db.query(`DELETE FROM workflow_schedules WHERE workflow_id = $1 AND NOT (node_id = ANY($2::text[]))`, [workflowId, keep])
  return { active: keep.length > 0, ...(error ? { error } : {}) }
}

export interface FireResult {
  fired: number
  skipped: number
  failed: number
}

/**
 * Starts the runs of every schedule due at `now`. A row is locked (SKIP LOCKED: two replicas never take the same one), its
 * run started with source_ref sched:<node>:<its fire time> (a retry after a crash finds the run and starts nobody twice),
 * and next_at moved to the first slot after `now` in the same transaction. The first steps run after the commit.
 */
export async function fireDueSchedules(now: Date, ctx?: Pick<PhaseCtx, 'stop'>): Promise<FireResult> {
  const out: FireResult = { fired: 0, skipped: 0, failed: 0 }
  for (let i = 0; i < 200 && !ctx?.stop(); i++) {
    const client = await outreachPool().connect()
    let started: string | null = null
    let claimed = false
    try {
      await client.query('BEGIN')
      const r = await client.query(
        `SELECT s.workflow_id, s.node_id, s.spec, s.tz, s.next_at FROM workflow_schedules s JOIN workflows w ON w.id = s.workflow_id AND w.status = 'active' AND w.archived_at IS NULL
          WHERE s.active AND s.next_at <= $1 ORDER BY s.next_at LIMIT 1 FOR UPDATE OF s SKIP LOCKED`,
        [now]
      )
      const row = r.rows[0]
      if (!row) {
        await client.query('COMMIT')
        break
      }
      claimed = true
      const fireAt = new Date(row.next_at)
      const next = nextFireTime(row.spec, row.tz, now)
      if (!next) {
        await client.query(`UPDATE workflow_schedules SET active = false WHERE workflow_id = $1 AND node_id = $2`, [row.workflow_id, row.node_id])
        await client.query('COMMIT')
        out.failed++
        continue
      }
      if (row.spec?.poll === 'rss') {
        // The schedule moves on first; the feed is read after the commit, and a failed read waits for the next slot.
        await client.query(`UPDATE workflow_schedules SET last_at = $3, next_at = $4 WHERE workflow_id = $1 AND node_id = $2`, [row.workflow_id, row.node_id, fireAt, next])
        await client.query('COMMIT')
        claimed = false
        const { pollRssTrigger } = await import('./items/rss-trigger')
        const polled = await pollRssTrigger(row.workflow_id, row.node_id, fireAt, now)
        if (polled.status === 'started') {
          out.fired++
          started = polled.runId
        } else out.skipped++
      } else {
        const res = await startRun({
          workflowId: row.workflow_id,
          subject: { type: 'none' },
          source: 'schedule',
          sourceRef: `sched:${row.node_id}:${fireAt.toISOString()}`,
          // The node that fired (an items graph may hold several triggers); n8n's Schedule Trigger reads `timestamp`.
          startNodeId: row.node_id,
          triggerData: { scheduledFor: fireAt.toISOString(), firedAt: now.toISOString(), timezone: row.tz, timestamp: fireAt.toISOString() },
          advance: false,
        })
        await client.query(`UPDATE workflow_schedules SET last_at = $3, next_at = $4 WHERE workflow_id = $1 AND node_id = $2`, [row.workflow_id, row.node_id, fireAt, next])
        await client.query('COMMIT')
        if ('run' in res) {
          out.fired++
          started = res.run.id
        } else out.skipped++
      }
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {})
      out.failed++
      console.error('[workflow] schedule fire failed:', (e as Error)?.message)
      if (claimed) break
    } finally {
      client.release()
    }
    if (started) {
      const { advanceRun } = await import('./engine')
      await advanceRun(started).catch(e => console.error('[workflow] scheduled run failed to advance:', (e as Error)?.message))
    }
  }
  return out
}
