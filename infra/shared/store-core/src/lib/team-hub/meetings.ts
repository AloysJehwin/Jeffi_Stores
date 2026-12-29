import { createEvent, cancelEvent, listUpcoming, updateEvent, type CalendarEvent } from '@/lib/google/calendar'
import { CALENDAR_SCOPE } from '@/lib/google/oauth'
import { isEmail } from '@/lib/google/gmail'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { channelMemberIds, requireMember } from './channels'
import { publishScoped } from './events'
import { accessTokenFor } from './google-account'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError, type TeamMeeting } from './types'

export interface MeetingInput {
  title: string
  description?: string | null
  startsAt: string
  endsAt: string
  timezone?: string
  channelId?: string | null
  attendeeAdminIds?: string[]
  extraEmails?: string[]
  meet?: boolean
}

const selectSql = (s: TeamScope) => `SELECT m.*, ${s.users.nameSql} AS organiser_name,
    COALESCE((SELECT json_agg(json_build_object('adminId', t.admin_id, 'email', t.email, 'response', t.response) ORDER BY t.email)
                FROM ${s.tables.attendees} t WHERE t.meeting_id = m.id), '[]'::json) AS attendees
  FROM ${s.tables.meetings} m ${s.users.join('m.created_by', 'LEFT')}`

export function toMeeting(r: any): TeamMeeting {
  return {
    id: r.id,
    channelId: r.channel_id ?? null,
    title: r.title,
    description: r.description ?? null,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    timezone: r.timezone,
    createdBy: r.created_by ?? null,
    organiserName: r.organiser_name ?? null,
    meetUrl: r.meet_url ?? null,
    htmlLink: r.html_link ?? null,
    status: r.status,
    synced: !!r.google_event_id,
    attendees: r.attendees ?? [],
  }
}

async function getMeeting(id: string, s: TeamScope): Promise<TeamMeeting | null> {
  const r = await s.db.queryOne(`${selectSql(s)} WHERE m.id = $1`, [id])
  return r ? toMeeting(r) : null
}

/** A tz name the runtime knows, else the store's own zone. */
async function zone(tz: string | undefined): Promise<string> {
  if (!tz) return (await getStoreRegion()).timeZone
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
    return tz
  } catch {
    throw new TeamHubError(400, 'Unknown time zone')
  }
}

export async function createMeeting(adminId: string, input: MeetingInput, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<TeamMeeting> {
  const title = input.title.trim().slice(0, 200)
  if (!title) throw new TeamHubError(400, 'A meeting needs a title')
  const start = new Date(input.startsAt)
  const end = new Date(input.endsAt)
  if (Number.isNaN(+start) || Number.isNaN(+end) || end <= start) throw new TeamHubError(400, 'The end must be after the start')
  if (input.channelId) await requireMember(input.channelId, adminId, s)
  const tz = await zone(input.timezone)
  const extra = [...new Set((input.extraEmails ?? []).map(e => e.trim().toLowerCase()).filter(Boolean))]
  if (extra.some(e => !isEmail(e))) throw new TeamHubError(400, 'Check the email addresses')
  const ids = [...new Set([...(input.attendeeAdminIds ?? []), ...(input.channelId && !input.attendeeAdminIds?.length ? await channelMemberIds(input.channelId, s) : [])])].filter(id => id !== adminId)
  const people = ids.length ? await s.db.queryMany<{ id: string; email: string }>(`SELECT a.id, ${s.users.emailSql} AS email FROM ${s.users.from} WHERE a.id = ANY($1::uuid[]) AND ${s.users.emailSql} IS NOT NULL`, [ids]) : []
  const attendees = [...people.map(p => ({ adminId: p.id, email: p.email.toLowerCase() })), ...extra.filter(e => !people.some(p => p.email.toLowerCase() === e)).map(email => ({ adminId: null as string | null, email }))]

  let event: CalendarEvent | null = null
  const g = await accessTokenFor(adminId, CALENDAR_SCOPE, s).catch(err => {
    if (err instanceof TeamHubError && err.status === 409) return null
    throw err
  })
  if (g) {
    event = await createEvent(g.token, { title, description: input.description, start, end, timezone: tz, attendees: attendees.map(a => a.email), meet: input.meet !== false })
  }
  const row = await s.db.queryOne<{ id: string }>(
    `INSERT INTO ${s.tables.meetings} (channel_id, title, description, starts_at, ends_at, timezone, created_by, google_event_id, google_calendar_id, meet_url, html_link)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [input.channelId ?? null, title, input.description?.trim() || null, start, end, tz, adminId, event?.id ?? null, event ? 'primary' : null, event?.meetUrl ?? null, event?.htmlLink ?? null]
  )
  for (const a of attendees) {
    await s.db.query(`INSERT INTO ${s.tables.attendees} (meeting_id, admin_id, email) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [row!.id, a.adminId, a.email])
  }
  const meeting = (await getMeeting(row!.id, s))!
  await publishScoped(s, [adminId, ...people.map(p => p.id)], { type: 'meeting', meetingId: meeting.id, action: 'created' })
  return meeting
}

/** Meetings the member organises or is invited to. */
export async function listMeetings(adminId: string, opts: { past?: boolean; limit?: number } = {}, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<TeamMeeting[]> {
  const rows = await s.db.queryMany(
    `${selectSql(s)}
      WHERE m.status = 'scheduled' AND ${opts.past ? 'm.ends_at < now()' : 'm.ends_at >= now()'}
        AND (m.created_by = $1 OR EXISTS (SELECT 1 FROM ${s.tables.attendees} t WHERE t.meeting_id = m.id AND t.admin_id = $1))
      ORDER BY m.starts_at ${opts.past ? 'DESC' : 'ASC'} LIMIT $2`,
    [adminId, Math.min(opts.limit ?? 50, 200)]
  )
  return rows.map(toMeeting)
}

async function organiserMeeting(adminId: string, id: string, s: TeamScope) {
  const m = await getMeeting(id, s)
  if (!m) throw new TeamHubError(404, 'Meeting not found')
  if (m.createdBy !== adminId) throw new TeamHubError(403, 'Only the organiser can change a meeting')
  return m
}

export async function updateMeeting(adminId: string, id: string, patch: Partial<Pick<MeetingInput, 'title' | 'description' | 'startsAt' | 'endsAt'>>, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<TeamMeeting> {
  const m = await organiserMeeting(adminId, id, s)
  const start = new Date(patch.startsAt ?? m.startsAt)
  const end = new Date(patch.endsAt ?? m.endsAt)
  if (end <= start) throw new TeamHubError(400, 'The end must be after the start')
  const title = patch.title?.trim().slice(0, 200) || m.title
  const description = patch.description !== undefined ? patch.description?.trim() || null : m.description
  const moved = +start !== +new Date(m.startsAt)
  await s.db.query(
    `UPDATE ${s.tables.meetings} SET title = $2, description = $3, starts_at = $4, ends_at = $5, reminder_sent_at = CASE WHEN $6::boolean THEN NULL ELSE reminder_sent_at END WHERE id = $1`,
    [id, title, description, start, end, moved]
  )
  if (m.synced) {
    const g = await accessTokenFor(adminId, CALENDAR_SCOPE, s)
    const eid = (await s.db.queryOne<{ google_event_id: string }>(`SELECT google_event_id FROM ${s.tables.meetings} WHERE id = $1`, [id]))!.google_event_id
    if (g) await updateEvent(g.token, eid, { title, description, start, end, timezone: m.timezone })
  }
  await publishScoped(s, [adminId, ...m.attendees.map(a => a.adminId).filter((x): x is string => !!x)], { type: 'meeting', meetingId: id, action: 'updated' })
  return (await getMeeting(id, s))!
}

export async function cancelMeeting(adminId: string, id: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<void> {
  const m = await organiserMeeting(adminId, id, s)
  if (m.synced) {
    const g = await accessTokenFor(adminId, CALENDAR_SCOPE, s)
    const eid = (await s.db.queryOne<{ google_event_id: string }>(`SELECT google_event_id FROM ${s.tables.meetings} WHERE id = $1`, [id]))!.google_event_id
    if (g) await cancelEvent(g.token, eid)
  }
  await s.db.query(`UPDATE ${s.tables.meetings} SET status = 'cancelled' WHERE id = $1`, [id])
  await publishScoped(s, [adminId, ...m.attendees.map(a => a.adminId).filter((x): x is string => !!x)], { type: 'meeting', meetingId: id, action: 'cancelled' })
}

/** The member's next events straight from their Google Calendar; empty when Google is not connected. */
export async function googleUpcoming(adminId: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<CalendarEvent[]> {
  try {
    const g = await accessTokenFor(adminId, CALENDAR_SCOPE, s)
    return g ? await listUpcoming(g.token, { max: 15 }) : []
  } catch {
    return []
  }
}
