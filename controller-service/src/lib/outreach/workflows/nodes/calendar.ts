import { createHash } from 'node:crypto'
import type { NodeResult } from '../types'
import { DAY_MS, DEFAULT_TZ, freeSlots, localText, MIN_MS, minutesOfDay, parseWhen, validZone } from './calendar-time'
import { ConnectorRefused } from './connector-send'
import { addresses, asBool, googleNode, listOf, str, type GoogleSession } from './google-client'
import { SCOPES } from './google-token'
import { stepKey, type NodeContext, type NodeExecutor } from './types'

// Calendar nodes: create, update, cancel, get, list and find free slots. Writes ask for calendar.events, reads for
// calendar.events.readonly, free/busy for calendar.freebusy only. A calendar is "primary" (the user a delegated key acts as
// or the refresh token's user) or the id of one shared with the service account. A dry run records the writes (library/dry.ts).

const API = 'https://www.googleapis.com/calendar/v3'
const CAL_ID = /^[A-Za-z0-9_.@#-]{1,200}$/
const EVENT_ID = /^[A-Za-z0-9_-]{5,1024}$/
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri']

const ok = (output: Record<string, unknown>): NodeResult => ({ kind: 'next', port: 'ok', output: { ok: true, ...output } })
const refuse = (code: string, message: string): never => {
  throw new ConnectorRefused(code, message)
}

export const calendarId = (v: unknown): string => {
  const id = str(v, 200) || 'primary'
  return CAL_ID.test(id) ? id : refuse('bad_calendar', 'That is not a calendar id')
}
const eventId = (v: unknown): string => {
  const id = str(v, 200)
  return EVENT_ID.test(id) ? id : refuse('event_id_required', 'An event id is required')
}
export const zoneOf = (v: unknown): string => {
  const tz = str(v, 60) || DEFAULT_TZ
  return validZone(tz) ? tz : refuse('bad_timezone', 'That is not a time zone (use a name like Asia/Kolkata)')
}
/** An ISO time (with or without an offset; without one it is wall-clock time in `tz`) to an instant. */
export const whenOf = (v: unknown, tz: string, field: string): number => {
  const ms = parseWhen(str(v, 40), tz)
  return Number.isFinite(ms) ? ms : refuse(`bad_${field}`, `${field} is not a date and time (like 2026-12-08T17:00)`)
}
const sendUpdates = (v: unknown): string => (v === 'none' ? 'none' : v === 'externalOnly' ? 'externalOnly' : 'all')

// ---- event shapes ----

interface GEvent {
  id?: string
  status?: string
  summary?: string
  description?: string
  location?: string
  htmlLink?: string
  hangoutLink?: string
  created?: string
  start?: { dateTime?: string; date?: string }
  end?: { dateTime?: string; date?: string }
  attendees?: { email?: string; responseStatus?: string }[]
  organizer?: { email?: string }
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] }
}

export const meetLinkOf = (e: GEvent): string | null => e.hangoutLink ?? e.conferenceData?.entryPoints?.find(p => p.entryPointType === 'video')?.uri ?? null

export function eventOut(e: GEvent): Record<string, unknown> {
  return {
    eventId: e.id ?? null,
    title: e.summary ?? '',
    description: (e.description ?? '').slice(0, 2000),
    location: e.location ?? '',
    start: e.start?.dateTime ?? e.start?.date ?? null,
    end: e.end?.dateTime ?? e.end?.date ?? null,
    status: e.status ?? null,
    attendees: (e.attendees ?? []).map(a => a.email).filter(Boolean),
    organizer: e.organizer?.email ?? null,
    htmlLink: e.htmlLink ?? null,
    meetLink: meetLinkOf(e),
  }
}

// ---- creating ----

export interface NewEvent {
  calendarId: string
  /** Idempotency: the same id twice is the same event. Lowercase hex from a hash of what asked for it. */
  id: string
  title: string
  description?: string
  location?: string
  start: number
  end: number
  tz: string
  attendees?: string[]
  meet?: boolean
  reminders?: { mode: 'default' | 'none' | 'custom'; minutes?: number }
  sendUpdates?: string
}

export const eventIdFor = (...seed: string[]): string => createHash('sha1').update(seed.join('\u0000')).digest('hex')

function remindersOf(c: Record<string, unknown>): NewEvent['reminders'] {
  const mode = c.reminders === 'none' || c.reminders === 'custom' ? c.reminders : 'default'
  const n = Number(c.reminderMinutes)
  return { mode, ...(mode === 'custom' ? { minutes: Number.isFinite(n) && n >= 0 ? Math.min(40320, Math.round(n)) : 30 } : {}) }
}

/** Creates the event (a repeat of the same id returns the existing one). Throws GoogleApiError on a refusal. */
export async function createEvent(g: GoogleSession, e: NewEvent): Promise<Record<string, unknown>> {
  if (!(e.end > e.start)) refuse('end_before_start', 'The end must be after the start')
  const body: Record<string, unknown> = {
    id: e.id,
    summary: e.title,
    ...(e.description ? { description: e.description } : {}),
    ...(e.location ? { location: e.location } : {}),
    start: { dateTime: new Date(e.start).toISOString(), timeZone: e.tz },
    end: { dateTime: new Date(e.end).toISOString(), timeZone: e.tz },
    ...(e.attendees?.length ? { attendees: e.attendees.map(email => ({ email })) } : {}),
    ...(e.meet ? { conferenceData: { createRequest: { requestId: e.id, conferenceSolutionKey: { type: 'hangoutsMeet' } } } } : {}),
  }
  const r = e.reminders
  if (r?.mode === 'none') body.reminders = { useDefault: false, overrides: [] }
  else if (r?.mode === 'custom') body.reminders = { useDefault: false, overrides: [{ method: 'popup', minutes: r.minutes ?? 30 }] }
  const q = new URLSearchParams({ sendUpdates: sendUpdates(e.sendUpdates), ...(e.meet ? { conferenceDataVersion: '1' } : {}) })
  const url = `${API}/calendars/${encodeURIComponent(e.calendarId)}/events`
  const made: GEvent = await g.call('POST', `${url}?${q.toString()}`, body, { allow: [409] })
  if (g.status === 409) {
    const existing: GEvent = await g.call('GET', `${url}/${encodeURIComponent(e.id)}`)
    return { ...eventOut(existing), replayed: true }
  }
  return eventOut(made)
}

/** Free/busy of the calendars over [start, end): true when any has something in it. */
async function busyBetween(g: GoogleSession, ids: string[], start: number, end: number, tz: string): Promise<boolean> {
  const fb = await g.call('POST', `${API}/freeBusy`, { timeMin: new Date(start).toISOString(), timeMax: new Date(end).toISOString(), timeZone: tz, items: ids.map(id => ({ id })) })
  return ids.some(id => (fb?.calendars?.[id]?.busy ?? []).length > 0)
}

async function createBody(g: GoogleSession, ctx: NodeContext): Promise<NodeResult> {
  const title = str(ctx.config.title, 300)
  if (!title) refuse('title_required', 'A title is required')
  const tz = zoneOf(ctx.config.timezone)
  const start = whenOf(ctx.config.start, tz, 'start')
  const dur = Number(ctx.config.durationMinutes)
  const end = str(ctx.config.end, 40) ? whenOf(ctx.config.end, tz, 'end') : start + (Number.isFinite(dur) && dur > 0 ? Math.min(dur, 1440) : 30) * MIN_MS
  const checkFree = asBool(ctx.config.checkFree)
  if (checkFree) {
    if (start < ctx.now.getTime()) return { kind: 'next', port: 'failed', output: { ok: false, error: 'in_the_past' } }
    // A slot the agent was offered may have been taken since: look again before booking it.
    const named = listOf(ctx.config.calendars, 10)
    const ids = (named.length ? named : [calendarId(ctx.config.calendarId)]).map(calendarId)
    if (end > start && (await busyBetween(g, ids, start, end, tz))) return { kind: 'next', port: 'failed', output: { ok: false, error: 'slot_taken' } }
  }
  const out = await createEvent(g, {
    calendarId: calendarId(ctx.config.calendarId),
    // Booking from a tool may happen more than once in a run, so a checked booking is told apart by its start; a step that
    // works through a list makes one event per item, two at the same time included.
    id: eventIdFor(ctx.run.id, ctx.node.id, ...(checkFree ? [String(start)] : []), ...(ctx.item !== undefined ? [stepKey(ctx)] : [])),
    title,
    description: String(ctx.config.description ?? '').slice(0, 8000),
    location: str(ctx.config.location, 500),
    start,
    end,
    tz,
    attendees: addresses(ctx.config.attendees, 100),
    meet: asBool(ctx.config.meet),
    reminders: remindersOf(ctx.config),
    sendUpdates: ctx.config.sendUpdates as string,
  })
  return ok(out)
}

const createPlain = googleNode('Calendar create', [SCOPES.calendarEvents], createBody)
const createChecked = googleNode('Calendar create', [SCOPES.calendarEvents, SCOPES.calendarFreebusy], createBody)

export const calendarCreate: NodeExecutor = {
  execute: ctx => (asBool(ctx.config.checkFree) ? createChecked : createPlain).execute(ctx),
}

// ---- update, cancel, get, list ----

export const calendarUpdate: NodeExecutor = googleNode('Calendar update', [SCOPES.calendarEvents], async (g, ctx) => {
  const cal = calendarId(ctx.config.calendarId)
  const id = eventId(ctx.config.eventId)
  const url = `${API}/calendars/${encodeURIComponent(cal)}/events/${encodeURIComponent(id)}`
  const tz = zoneOf(ctx.config.timezone)
  const patch: Record<string, unknown> = {}
  const title = str(ctx.config.title, 300)
  if (title) patch.summary = title
  if (str(ctx.config.description, 8000)) patch.description = String(ctx.config.description).slice(0, 8000)
  if (str(ctx.config.location, 500)) patch.location = str(ctx.config.location, 500)
  if (str(ctx.config.attendees, 5000)) patch.attendees = addresses(ctx.config.attendees, 100).map(email => ({ email }))
  const startText = str(ctx.config.start, 40)
  const endText = str(ctx.config.end, 40)
  if (startText || endText) {
    let start = startText ? whenOf(startText, tz, 'start') : NaN
    let end = endText ? whenOf(endText, tz, 'end') : NaN
    if (!startText || !endText) {
      // Only one side given: keep the event's length (new start) or its start (new end).
      const cur: GEvent = await g.call('GET', url)
      const cs = Date.parse(cur.start?.dateTime ?? '')
      const ce = Date.parse(cur.end?.dateTime ?? '')
      if (!Number.isFinite(cs) || !Number.isFinite(ce)) refuse('all_day_event', 'Give both the start and the end to change an all-day event')
      if (!startText) start = cs
      else end = start + (ce - cs)
    }
    if (!(end > start)) refuse('end_before_start', 'The end must be after the start')
    patch.start = { dateTime: new Date(start).toISOString(), timeZone: tz }
    patch.end = { dateTime: new Date(end).toISOString(), timeZone: tz }
  }
  if (!Object.keys(patch).length) refuse('nothing_to_update', 'Fill in at least one field to change')
  const updated: GEvent = await g.call('PATCH', `${url}?sendUpdates=${sendUpdates(ctx.config.sendUpdates)}`, patch)
  return ok(eventOut(updated))
})

export const calendarCancel: NodeExecutor = googleNode('Calendar cancel', [SCOPES.calendarEvents], async (g, ctx) => {
  const cal = calendarId(ctx.config.calendarId)
  const id = eventId(ctx.config.eventId)
  await g.call('DELETE', `${API}/calendars/${encodeURIComponent(cal)}/events/${encodeURIComponent(id)}?sendUpdates=${sendUpdates(ctx.config.sendUpdates)}`, undefined, { allow: [404, 410] })
  return ok({ eventId: id, cancelled: g.status === 204 || g.status === 200, alreadyGone: g.status === 404 || g.status === 410 })
})

export const calendarGet: NodeExecutor = googleNode('Calendar get', [SCOPES.calendarEventsRead], async (g, ctx) => {
  const e: GEvent = await g.call('GET', `${API}/calendars/${encodeURIComponent(calendarId(ctx.config.calendarId))}/events/${encodeURIComponent(eventId(ctx.config.eventId))}`)
  return ok(eventOut(e))
})

export const calendarList: NodeExecutor = googleNode('Calendar list', [SCOPES.calendarEventsRead], async (g, ctx) => {
  const tz = zoneOf(ctx.config.timezone)
  const from = str(ctx.config.from, 40) ? whenOf(ctx.config.from, tz, 'from') : ctx.now.getTime()
  const to = str(ctx.config.to, 40) ? whenOf(ctx.config.to, tz, 'to') : from + 7 * DAY_MS
  if (!(to > from)) refuse('end_before_start', 'The end of the range must be after its start')
  const n = Number(ctx.config.maxResults)
  const q = new URLSearchParams({ timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: String(Number.isInteger(n) ? Math.min(100, Math.max(1, n)) : 25) })
  const text = str(ctx.config.query, 200)
  if (text) q.set('q', text)
  const r = await g.call('GET', `${API}/calendars/${encodeURIComponent(calendarId(ctx.config.calendarId))}/events?${q.toString()}`, undefined, { maxAnswer: 256 * 1024 })
  const events = ((Array.isArray(r.items) ? r.items : []) as GEvent[]).filter(e => e.status !== 'cancelled').map(eventOut)
  return ok({ count: events.length, events })
})

// ---- free slots ----

export interface SlotParams {
  calendars: string[]
  from: number
  days: number
  tz: string
  workStart: number
  workEnd: number
  workDays: string[]
  slotMinutes: number
  count: number
  noticeMinutes: number
}

/** Working-hours settings from a node's or a tool's config, checked. */
export function slotParams(c: Record<string, unknown>, now: Date): SlotParams {
  const tz = zoneOf(c.timezone)
  const workStart = minutesOfDay(str(c.workStart, 5) || '09:00')
  const workEnd = minutesOfDay(str(c.workEnd, 5) || '18:00')
  if (workStart === null || workEnd === null || workEnd <= workStart) refuse('bad_hours', 'Working hours must be like 09:00 to 18:00')
  const num = (v: unknown, d: number, lo: number, hi: number) => {
    const n = Number(v)
    return Number.isFinite(n) && String(v ?? '').trim() !== '' ? Math.min(hi, Math.max(lo, Math.round(n))) : d
  }
  const days = listOf(c.workDays, 7).map(x => x.toLowerCase().slice(0, 3)).filter(x => ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].includes(x))
  const calendars = (listOf(c.calendars, 10).length ? listOf(c.calendars, 10) : ['primary']).map(calendarId)
  return {
    calendars,
    from: str(c.from, 40) ? whenOf(c.from, tz, 'from') : now.getTime(),
    days: num(c.days, 7, 1, 30),
    tz,
    workStart: workStart as number,
    workEnd: workEnd as number,
    workDays: days.length ? days : WEEKDAYS,
    slotMinutes: num(c.slotMinutes, 30, 5, 480),
    count: num(c.count, 3, 1, 20),
    noticeMinutes: num(c.noticeMinutes, 60, 0, 10080),
  }
}

export interface Slot {
  start: string
  end: string
  /** Wall-clock text in the zone, for speaking or writing it out. */
  label: string
}

/** The first free slots across the calendars (free/busy), inside working hours. A calendar that cannot be read refuses. */
export async function findSlots(g: GoogleSession, p: SlotParams, now: Date): Promise<Slot[]> {
  const timeMax = p.from + (p.days + 1) * DAY_MS
  const r = await g.call('POST', `${API}/freeBusy`, { timeMin: new Date(p.from).toISOString(), timeMax: new Date(timeMax).toISOString(), timeZone: p.tz, items: p.calendars.map(id => ({ id })) })
  const busy: [number, number][] = []
  for (const id of p.calendars) {
    const c = r?.calendars?.[id]
    if (!c || (Array.isArray(c.errors) && c.errors.length)) refuse(`calendar_not_readable:${id.slice(0, 80)}`, 'The calendar is not shared with the connection')
    for (const b of Array.isArray(c.busy) ? c.busy : []) {
      const s = Date.parse(b.start)
      const e = Date.parse(b.end)
      if (Number.isFinite(s) && Number.isFinite(e)) busy.push([s, e])
    }
  }
  return freeSlots({ busy, from: p.from, days: p.days, tz: p.tz, workStart: p.workStart, workEnd: p.workEnd, workDays: p.workDays, slotMinutes: p.slotMinutes, count: p.count, notBefore: now.getTime() + p.noticeMinutes * MIN_MS }).map(s => ({
    start: new Date(s.start).toISOString(),
    end: new Date(s.end).toISOString(),
    label: localText(s.start, p.tz),
  }))
}

export const calendarFindSlots: NodeExecutor = googleNode('Calendar free slots', [SCOPES.calendarFreebusy], async (g, ctx) => {
  const p = slotParams(ctx.config, ctx.now)
  const slots = await findSlots(g, p, ctx.now)
  const output = { ok: true, count: slots.length, timezone: p.tz, slots }
  return { kind: 'next', port: slots.length ? 'ok' : 'no_slots', output }
})

export const CALENDAR_EXECUTORS: Record<string, NodeExecutor> = {
  'calendar.create': calendarCreate,
  'calendar.update': calendarUpdate,
  'calendar.cancel': calendarCancel,
  'calendar.get': calendarGet,
  'calendar.list': calendarList,
  'calendar.find_slots': calendarFindSlots,
}

export const CALENDAR_API = API
