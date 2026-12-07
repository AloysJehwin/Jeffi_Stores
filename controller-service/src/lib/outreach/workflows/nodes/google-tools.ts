import { outreachPool } from '../../db'
import { redactString } from '../redact'
import { calendarId, createEvent, eventIdFor, findSlots, slotParams, whenOf, zoneOf } from './calendar'
import { localText, MIN_MS } from './calendar-time'
import { ConnectorRefused } from './connector-send'
import { addresses, GoogleApiError, googleSession, str } from './google-client'
import { sendMime } from './gmail'
import { GoogleTokenError, SCOPES } from './google-token'

// What the agent's Google tools do on a live call (tool.calendar.find_slots, tool.calendar.book, tool.gmail.send). attach.ts compiles
// each node into a custom tool of kind 'google'; agent/custom-tools.ts hands the call to runGoogleTool. The model hears short
// text, never a raw answer. In a test or dry call a booking or a mail is only described, never made.

export const GOOGLE_TOOL_NAMES = ['calendar.find_slots', 'calendar.book', 'gmail.send'] as const

export interface GoogleToolInput {
  spec: { name: string; nodeId: string; config: Record<string, unknown> }
  args: unknown
  timeoutS?: number
  contact?: { id?: string | null }
  call: { id: string; workflow_run_id?: string | null }
  now?: Date
}

export interface GoogleToolResult {
  ok: boolean
  /** What the model hears. */
  text?: string
  error?: string
}

const DEFAULT_TIMEOUT_S = 8

/** The agent's arguments as short strings. */
function argsOf(raw: unknown): Record<string, string> {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(o)) if (typeof v === 'string' || typeof v === 'number') out[k] = String(v).slice(0, 5000)
  return out
}

/** A test or dry call only describes what it would do. */
async function pretend(runId: string | null | undefined): Promise<boolean> {
  if (!runId) return false
  try {
    const r = await outreachPool().query(`SELECT is_dry, source FROM workflow_runs WHERE id = $1`, [runId])
    const row = r.rows?.[0] as { is_dry?: boolean | null; source?: string } | undefined
    return !!row && (!!row.is_dry || row.source === 'test')
  } catch {
    return false
  }
}

const say = (text: string): GoogleToolResult => ({ ok: true, text })
const no = (error: string, text?: string): GoogleToolResult => ({ ok: false, error, ...(text ? { text } : {}) })

async function runFindSlots(i: GoogleToolInput, a: Record<string, string>, now: Date, signal: AbortSignal, secrets: string[]): Promise<GoogleToolResult> {
  const c = i.spec.config
  const g = await googleSession(c.connectionId, [SCOPES.calendarFreebusy], { now, signal, secrets })
  const p = slotParams({ ...c, from: a.after ? a.after : undefined }, now)
  const slots = await findSlots(g, p, now)
  if (!slots.length) return say('There are no free slots in that period. Offer to look at a later date.')
  return say(`Free slots (${p.tz}): ${slots.map(s => `${s.label} [start=${s.start}]`).join('; ')}. Offer two or three; to book one, pass its start value.`)
}

async function runBook(i: GoogleToolInput, a: Record<string, string>, now: Date, signal: AbortSignal, secrets: string[]): Promise<GoogleToolResult> {
  const c = i.spec.config
  const tz = zoneOf(c.timezone)
  if (!a.start) return no('start_required', 'Which slot? Pass the start value of one of the free slots.')
  const start = whenOf(a.start, tz, 'start')
  if (start < now.getTime()) return no('in_the_past', 'That time has already passed. Offer another slot.')
  const dur = Number(c.durationMinutes)
  const minutes = Number.isFinite(dur) && dur > 0 ? Math.min(dur, 480) : 30
  const end = start + minutes * MIN_MS
  const cal = calendarId(c.calendarId)
  let attendees: string[] = []
  try {
    attendees = a.attendee_email ? addresses(a.attendee_email, 1) : []
  } catch {
    return no('invalid_email', 'That email address does not look right. Ask the person to spell it again.')
  }
  const label = localText(start, tz)
  if (await pretend(i.call.workflow_run_id)) return say(`Test call: this would have booked ${label} (${tz}) for ${minutes} minutes${attendees.length ? ` and invited ${attendees[0]}` : ''}. Nothing was booked.`)
  const g = await googleSession(c.connectionId, [SCOPES.calendarEvents, SCOPES.calendarFreebusy], { now, signal, secrets })
  // The slot may have been taken since it was offered.
  const checked = (listCalendars(c.calendars, cal))
  const fb = await g.call('POST', 'https://www.googleapis.com/calendar/v3/freeBusy', { timeMin: new Date(start).toISOString(), timeMax: new Date(end).toISOString(), timeZone: tz, items: checked.map(id => ({ id })) })
  const busy = checked.some(id => (fb?.calendars?.[id]?.busy ?? []).length > 0)
  if (busy) return no('slot_taken', 'That slot has just been taken. Look for free slots again and offer another.')
  const who = [a.attendee_name, a.attendee_email].filter(Boolean).join(' ')
  const made = await createEvent(g, {
    calendarId: cal,
    id: eventIdFor('call', i.call.id, i.spec.nodeId, String(start)),
    title: str(c.title, 300) || 'Demo call',
    description: [String(c.description ?? '').slice(0, 2000), who ? `Booked on a call with ${who}.` : 'Booked on a call.'].filter(Boolean).join('\n\n'),
    start,
    end,
    tz,
    attendees,
    meet: c.meet !== false && c.meet !== 'false',
    reminders: { mode: 'default' },
    sendUpdates: c.notify === 'none' ? 'none' : 'all',
  })
  const meet = typeof made.meetLink === 'string' && made.meetLink ? ` The Meet link is ${made.meetLink}.` : ''
  return say(`Booked ${label} (${tz}) for ${minutes} minutes.${meet}${attendees.length ? ` An invite is going to ${attendees[0]}.` : ''}`)
}

const listCalendars = (v: unknown, fallback: string): string[] => {
  const items = (typeof v === 'string' ? v.split(/[,\n]+/) : Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string').map(x => x.trim()).filter(Boolean)
  return (items.length ? items : [fallback]).slice(0, 10).map(calendarId)
}

async function runSend(i: GoogleToolInput, a: Record<string, string>, now: Date, signal: AbortSignal, secrets: string[]): Promise<GoogleToolResult> {
  const c = i.spec.config
  let to: string[]
  try {
    to = addresses(str(c.to, 500) || a.to)
  } catch {
    return no('invalid_email', 'That email address does not look right. Ask the person to spell it again.')
  }
  if (!to.length) return no('to_required', 'Who should it go to? Ask for an email address.')
  const subject = str(c.subject, 300) || str(a.subject, 300)
  const body = (a.body ?? '').trim()
  if (!subject || !body) return no('empty_message', 'The email needs a subject and a body.')
  if (await pretend(i.call.workflow_run_id)) return say(`Test call: this would have emailed ${to[0]} "${subject}". Nothing was sent.`)
  const g = await googleSession(c.connectionId, [SCOPES.gmailSend], { now, signal, secrets })
  await sendMime(g, { to, cc: addresses(c.cc, 10), replyTo: addresses(c.replyTo, 5), subject, body })
  return say(`The email to ${to[0]} has been sent.`)
}

/** Runs one Google tool for the live call; a failure is a result the model can say something about, never a throw. */
export async function runGoogleTool(i: GoogleToolInput): Promise<GoogleToolResult> {
  const secrets: string[] = []
  const now = i.now ?? new Date()
  const timeoutS = i.timeoutS && i.timeoutS > 0 ? i.timeoutS : DEFAULT_TIMEOUT_S
  try {
    const signal = AbortSignal.timeout(timeoutS * 1000)
    const a = argsOf(i.args)
    switch (i.spec.config.tool) {
      case 'calendar.find_slots':
        return await runFindSlots(i, a, now, signal, secrets)
      case 'calendar.book':
        return await runBook(i, a, now, signal, secrets)
      case 'gmail.send':
        return await runSend(i, a, now, signal, secrets)
      default:
        return no('unknown_tool')
    }
  } catch (e) {
    const timedOut = (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError'
    const code = timedOut ? 'timeout' : e instanceof ConnectorRefused ? e.code : e instanceof GoogleApiError ? `http_${e.status}` : e instanceof GoogleTokenError ? 'token_failed' : 'failed'
    console.error(`[outreach] google tool ${i.spec.name} failed: ${code}`)
    return no(redactString(code, { secrets }))
  }
}
