import { googleJson } from './oauth'

const API = 'https://www.googleapis.com/calendar/v3'

export interface NewMeeting {
  id?: string
  title: string
  description?: string | null
  start: string | Date
  end: string | Date
  timezone: string
  attendees: string[]
  meet?: boolean
  calendarId?: string
}

export interface CalendarEvent {
  id: string
  title: string
  start: string | null
  end: string | null
  meetUrl: string | null
  htmlLink: string | null
  attendees: { email: string; response: string }[]
  status: string
}

const iso = (v: string | Date) => new Date(v).toISOString()

export function eventOut(e: any): CalendarEvent {
  const meet = e?.hangoutLink || e?.conferenceData?.entryPoints?.find((p: any) => p.entryPointType === 'video')?.uri || null
  return {
    id: String(e?.id ?? ''),
    title: String(e?.summary ?? ''),
    start: e?.start?.dateTime ?? e?.start?.date ?? null,
    end: e?.end?.dateTime ?? e?.end?.date ?? null,
    meetUrl: meet,
    htmlLink: e?.htmlLink ?? null,
    attendees: (e?.attendees ?? []).map((a: any) => ({ email: String(a.email), response: String(a.responseStatus ?? 'needsAction') })),
    status: String(e?.status ?? 'confirmed'),
  }
}

/** Creates the event; Google emails the invites (sendUpdates=all) and mints a Meet link on request. */
export async function createEvent(accessToken: string, m: NewMeeting): Promise<CalendarEvent> {
  const cal = encodeURIComponent(m.calendarId || 'primary')
  const requestId = m.id || Math.random().toString(36).slice(2)
  const body = {
    summary: m.title,
    ...(m.description ? { description: m.description } : {}),
    start: { dateTime: iso(m.start), timeZone: m.timezone },
    end: { dateTime: iso(m.end), timeZone: m.timezone },
    ...(m.attendees.length ? { attendees: m.attendees.map(email => ({ email })) } : {}),
    ...(m.meet !== false ? { conferenceData: { createRequest: { requestId, conferenceSolutionKey: { type: 'hangoutsMeet' } } } } : {}),
  }
  const q = new URLSearchParams({ sendUpdates: 'all', conferenceDataVersion: '1' })
  return eventOut(await googleJson(accessToken, 'POST', `${API}/calendars/${cal}/events?${q}`, body))
}

export async function updateEvent(
  accessToken: string,
  eventId: string,
  patch: Partial<Pick<NewMeeting, 'title' | 'description' | 'start' | 'end' | 'timezone' | 'attendees'>>,
  calendarId = 'primary'
): Promise<CalendarEvent> {
  const body: Record<string, unknown> = {}
  if (patch.title !== undefined) body.summary = patch.title
  if (patch.description !== undefined) body.description = patch.description ?? ''
  if (patch.start) body.start = { dateTime: iso(patch.start), ...(patch.timezone ? { timeZone: patch.timezone } : {}) }
  if (patch.end) body.end = { dateTime: iso(patch.end), ...(patch.timezone ? { timeZone: patch.timezone } : {}) }
  if (patch.attendees) body.attendees = patch.attendees.map(email => ({ email }))
  const url = `${API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`
  return eventOut(await googleJson(accessToken, 'PATCH', url, body))
}

/** Deletes the event and tells the attendees; an event already gone (404/410) counts as cancelled. */
export async function cancelEvent(accessToken: string, eventId: string, calendarId = 'primary'): Promise<void> {
  const url = `${API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`
  await googleJson(accessToken, 'DELETE', url, undefined, [404, 410, 204])
}

export async function listUpcoming(accessToken: string, opts: { calendarId?: string; max?: number; from?: Date } = {}): Promise<CalendarEvent[]> {
  const q = new URLSearchParams({
    timeMin: (opts.from ?? new Date()).toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: String(Math.min(Math.max(opts.max ?? 25, 1), 100)),
  })
  const d = await googleJson<{ items?: any[] }>(accessToken, 'GET', `${API}/calendars/${encodeURIComponent(opts.calendarId || 'primary')}/events?${q}`)
  return (d?.items ?? []).filter(e => e.status !== 'cancelled').map(eventOut)
}
