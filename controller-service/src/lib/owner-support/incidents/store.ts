import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import type { SupportChannel } from '../types'
import { reportOwner } from './owner-store'
import {
  isOpen,
  MAX_EXCERPT,
  MAX_MEDIA,
  mediaKind,
  OPEN_STATUSES,
  type Incident,
  type IncidentArea,
  type IncidentCards,
  type IncidentDetailResponse,
  type IncidentEvent,
  type IncidentEventKind,
  type IncidentFile,
  type IncidentListResponse,
  type IncidentReport,
  type IncidentSeverity,
  type IncidentStatus,
  type NotifyState,
  type ReportMedia,
  type ReportSource,
} from './types'

// The incident tables (control plane, tables/support-incidents.sql), through the control-plane pool (the flagship DB).

const pool = () => controlPlanePool()
type Row = Record<string, any>

const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString())
export const PAGE_SIZE = 30
/** The cards' answer and fix times look back this far. */
export const CARD_DAYS = 30

// updated_key: updated_at to the microsecond, for the list's cursor (an ISO string stops at milliseconds).
const SELECT = `
  SELECT i.*, u.name AS owner_name, u.email AS owner_email, to_char(i.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_key,
         (SELECT count(*) FROM support_incident_reports r WHERE r.incident_id = i.id)::int AS report_count,
         (SELECT count(*) FROM support_incident_reports r WHERE r.incident_id = i.id AND r.notify_state IS DISTINCT FROM 'sent')::int AS untold_count
    FROM support_incidents i
    LEFT JOIN controller_users u ON u.id = i.owner_controller_user_id`

export function toIncident(r: Row): Incident {
  return {
    id: String(r.id),
    number: Number(r.number),
    title: String(r.title),
    area: r.area as IncidentArea,
    detail: r.detail ?? null,
    severity: r.severity as IncidentSeverity,
    status: r.status as IncidentStatus,
    ownerId: r.owner_controller_user_id ?? null,
    ownerName: r.owner_name || r.owner_email || null,
    reports: Number(r.report_count) || 0,
    untold: Number(r.untold_count) || 0,
    firstReportedAt: iso(r.first_reported_at)!,
    answeredAt: iso(r.answered_at),
    fixedAt: iso(r.fixed_at),
    closedAt: iso(r.closed_at),
    notifiedAt: iso(r.notified_at),
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
  }
}

export async function getIncident(id: string): Promise<Incident | null> {
  const r = await pool().query(`${SELECT} WHERE i.id = $1`, [id])
  return r.rows[0] ? toIncident(r.rows[0]) : null
}

export async function incidentDetail(id: string): Promise<IncidentDetailResponse | null> {
  const incident = await getIncident(id)
  if (!incident) return null
  const [reports, events] = await Promise.all([listReports(id), listEvents(id)])
  return { incident, reports, events }
}

/** A controller member who can own an incident. */
export async function memberExists(id: string): Promise<boolean> {
  const r = await pool().query(`SELECT 1 FROM controller_users WHERE id = $1`, [id])
  return r.rows.length > 0
}

export interface ListInput {
  /** A status, 'open' (new, investigating, fixing) or 'all'. */
  status: IncidentStatus | 'open' | 'all'
  severity?: IncidentSeverity | null
  area?: IncidentArea | null
  q?: string | null
  cursor?: string | null
}

export const encodeCursor = (at: string, id: string) => Buffer.from(`${at}|${id}`).toString('base64url')
export function decodeCursor(c: string | null | undefined): { at: string; id: string } | null {
  if (!c) return null
  const [at, id] = Buffer.from(c, 'base64url').toString().split('|')
  return at && id && !Number.isNaN(Date.parse(at)) && /^[0-9a-f-]{36}$/i.test(id) ? { at, id } : null
}

/** The latest change first; keyset-paged on (updated_at, id) within the filters. */
export async function listIncidents(i: ListInput): Promise<IncidentListResponse> {
  const where: string[] = []
  const args: unknown[] = []
  const arg = (v: unknown) => `$${args.push(v)}`
  if (i.status === 'open') where.push(`i.status = ANY(${arg(OPEN_STATUSES)}::text[])`)
  else if (i.status !== 'all') where.push(`i.status = ${arg(i.status)}`)
  if (i.severity) where.push(`i.severity = ${arg(i.severity)}`)
  if (i.area) where.push(`i.area = ${arg(i.area)}`)
  const q = i.q?.trim()
  if (q) {
    const like = arg(`%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`)
    const num = /^#?\d{1,9}$/.test(q) ? ` OR i.number = ${arg(Number(q.replace('#', '')))}` : ''
    where.push(`(i.title ILIKE ${like} OR i.detail ILIKE ${like}${num})`)
  }
  const cur = decodeCursor(i.cursor)
  if (cur) where.push(`(i.updated_at, i.id) < (${arg(cur.at)}::timestamptz, ${arg(cur.id)}::uuid)`)
  const sql = `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY i.updated_at DESC, i.id DESC LIMIT ${PAGE_SIZE + 1}`
  const [rows, counts, cards] = await Promise.all([pool().query(sql, args), statusCounts(), incidentCards()])
  const last = rows.rows[PAGE_SIZE - 1]
  const more = rows.rows.length > PAGE_SIZE && last
  return { incidents: rows.rows.slice(0, PAGE_SIZE).map(toIncident), counts, cards, nextCursor: more ? encodeCursor(String(last.updated_key), String(last.id)) : null }
}

async function statusCounts(): Promise<IncidentListResponse['counts']> {
  const r = await pool().query(`SELECT status, count(*)::int AS n FROM support_incidents GROUP BY status`)
  const counts: IncidentListResponse['counts'] = { open: 0, all: 0 }
  for (const row of r.rows) {
    const s = row.status as IncidentStatus
    counts[s] = row.n
    counts.all = (counts.all ?? 0) + row.n
    if (isOpen(s)) counts.open = (counts.open ?? 0) + row.n
  }
  return counts
}

/** Open and critical now; median minutes from the first report to someone taking it, and to the fix (last CARD_DAYS days). */
export async function incidentCards(): Promise<IncidentCards> {
  const r = await pool().query(
    `SELECT count(*) FILTER (WHERE status = ANY($1::text[]))::int AS open,
            count(*) FILTER (WHERE status = ANY($1::text[]) AND severity = 'critical')::int AS critical,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM answered_at - first_reported_at) / 60)
              FILTER (WHERE answered_at IS NOT NULL AND first_reported_at > now() - make_interval(days => $2)) AS answer_minutes,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM fixed_at - first_reported_at) / 60)
              FILTER (WHERE fixed_at IS NOT NULL AND fixed_at > now() - make_interval(days => $2)) AS fix_minutes
       FROM support_incidents`,
    [OPEN_STATUSES, CARD_DAYS]
  )
  const row = r.rows[0] ?? {}
  const minutes = (v: unknown) => (v == null ? null : Math.max(0, Math.round(Number(v))))
  return { open: Number(row.open) || 0, critical: Number(row.critical) || 0, answerMinutes: minutes(row.answer_minutes), fixMinutes: minutes(row.fix_minutes) }
}

export interface Actor {
  id: string | null
  name: string | null
}

export async function addEvent(
  incidentId: string,
  e: { kind: IncidentEventKind; body?: string | null; from?: string | null; to?: string | null; file?: (IncidentFile & { key: string }) | null; actor?: Actor | null; ownerId?: string | null }
): Promise<IncidentEvent> {
  const r = await pool().query(
    `INSERT INTO support_incident_events (incident_id, kind, body, from_value, to_value, file, actor_controller_user_id, actor_name, owner_id)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9) RETURNING *`,
    [incidentId, e.kind, e.body ?? null, e.from ?? null, e.to ?? null, e.file ? JSON.stringify(e.file) : null, e.actor?.id ?? null, e.actor?.name ?? null, e.ownerId ?? null]
  )
  await pool().query(`UPDATE support_incidents SET updated_at = now() WHERE id = $1`, [incidentId])
  return toEvent(r.rows[0])
}

export function toEvent(r: Row): IncidentEvent {
  const f = r.file && typeof r.file === 'object' ? r.file : null
  return {
    id: String(r.id),
    kind: r.kind as IncidentEventKind,
    body: r.body ?? null,
    from: r.from_value ?? null,
    to: r.to_value ?? null,
    file: f ? { name: String(f.name ?? 'file'), mime: String(f.mime ?? 'application/octet-stream'), size: Number(f.size) || 0 } : null,
    actorName: r.actor_name ?? null,
    byOwner: r.kind === 'owner_note',
    at: iso(r.created_at)!,
  }
}

export async function listEvents(incidentId: string): Promise<IncidentEvent[]> {
  const r = await pool().query(`SELECT * FROM support_incident_events WHERE incident_id = $1 ORDER BY created_at, id`, [incidentId])
  return r.rows.map(toEvent)
}

/** The stored key of a file on this incident's timeline (the team's or an owner's), for its link. */
export async function fileKey(incidentId: string, eventId: string): Promise<(IncidentFile & { key: string }) | null> {
  const r = await pool().query(`SELECT file FROM support_incident_events WHERE id = $1 AND incident_id = $2 AND kind IN ('file', 'owner_note') AND file IS NOT NULL`, [eventId, incidentId])
  const f = r.rows[0]?.file
  return f?.key ? { key: String(f.key), name: String(f.name ?? 'file'), mime: String(f.mime ?? 'application/octet-stream'), size: Number(f.size) || 0 } : null
}

// One person for the fix notice: the owner the report names, else the number they wrote from, else their address.
const REPORT_SELECT = `
  SELECT r.*, COALESCE(o.name, oc.contact_name, tw.contact_name, tc.owner_name, tw.phone) AS person_name, COALESCE(t.display_name, tc.business_name) AS store_name,
         CASE WHEN r.owner_id IS NOT NULL THEN 'o:' || r.owner_id::text
              WHEN regexp_replace(COALESCE(oc.contact_phone, tw.phone, ''), '[^0-9]', '', 'g') <> '' THEN 'p:' || regexp_replace(COALESCE(oc.contact_phone, tw.phone, ''), '[^0-9]', '', 'g')
              WHEN COALESCE(oc.contact_email, '') <> '' THEN 'e:' || lower(oc.contact_email)
              ELSE 'c:' || r.conversation_id::text END AS reporter
    FROM support_incident_reports r
    LEFT JOIN owners o ON o.id = r.owner_id
    LEFT JOIN tenants t ON t.id = r.tenant_id
    LEFT JOIN owner_support_conversations oc ON r.source = 'owner' AND oc.id = r.conversation_id
    LEFT JOIN team_wa_conversations tw ON r.source = 'team' AND tw.id = r.conversation_id
    LEFT JOIN outreach_contacts tc ON tc.id = tw.contact_id`

export function toReport(r: Row): IncidentReport {
  return {
    id: String(r.id),
    source: r.source as ReportSource,
    conversationId: String(r.conversation_id),
    reporter: String(r.reporter ?? `c:${r.conversation_id}`),
    ownerId: r.owner_id ?? null,
    tenantId: r.tenant_id ?? null,
    name: r.person_name ?? null,
    store: r.store_name ?? null,
    channel: r.channel as SupportChannel,
    excerpt: r.excerpt ?? null,
    media: Array.isArray(r.media) ? r.media.map(toMedia).filter((m: ReportMedia | null): m is ReportMedia => !!m) : [],
    reportedAt: iso(r.reported_at)!,
    notify: r.notify_state ? { state: r.notify_state as NotifyState, error: r.notify_error ?? null, at: iso(r.notified_at)! } : null,
  }
}

function toMedia(m: Row): ReportMedia | null {
  if (!m || typeof m !== 'object' || !m.conversationId) return null
  const mime = m.mime ? String(m.mime) : null
  return {
    kind: mediaKind(mime) ?? 'document',
    mime,
    name: m.name ? String(m.name) : null,
    size: Number(m.size) || null,
    source: m.source === 'team' ? 'team' : 'owner',
    conversationId: String(m.conversationId),
    messageId: m.messageId ? String(m.messageId) : null,
  }
}

export async function listReports(incidentId: string): Promise<IncidentReport[]> {
  const r = await pool().query(`${REPORT_SELECT} WHERE r.incident_id = $1 ORDER BY r.reported_at, r.id`, [incidentId])
  return r.rows.map(toReport)
}

export interface ReportInput {
  source: ReportSource
  conversationId: string
  tenantId: string | null
  channel: SupportChannel
  excerpt: string | null
  media: ReportMedia[]
  reportedAt: string | null
}

/**
 * Adds a conversation's report (once per incident) and moves the first report back if this one is older. The owner it
 * names comes from the conversation (reportOwner), never from the inbox's guess by number. A person already told of the
 * fix is told with it too.
 */
export async function addReport(incidentId: string, rep: ReportInput, actor: Actor): Promise<IncidentReport | null> {
  const r = await pool().query(
    `INSERT INTO support_incident_reports (incident_id, source, conversation_id, tenant_id, channel, excerpt, media, reported_at, added_by_controller_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, COALESCE($8::timestamptz, now()), $9)
     ON CONFLICT (incident_id, source, conversation_id) DO NOTHING RETURNING id`,
    [incidentId, rep.source, rep.conversationId, rep.tenantId, rep.channel, rep.excerpt?.slice(0, MAX_EXCERPT) ?? null, JSON.stringify(rep.media.slice(0, MAX_MEDIA)), rep.reportedAt, actor.id]
  )
  if (!r.rows[0]) return null
  await pool().query(`UPDATE support_incident_reports r SET owner_id = ${reportOwner('r')} WHERE r.id = $1`, [r.rows[0].id])
  await pool().query(
    `UPDATE support_incidents SET first_reported_at = LEAST(first_reported_at, (SELECT reported_at FROM support_incident_reports WHERE id = $2)) WHERE id = $1`,
    [incidentId, r.rows[0].id]
  )
  const all = await listReports(incidentId)
  const me = all.find(x => x.id === String(r.rows[0].id))
  const told = me && all.find(x => x.id !== me.id && x.reporter === me.reporter && x.notify?.state === 'sent')
  if (told) await pool().query(`UPDATE support_incident_reports SET notify_state = 'sent', notify_error = NULL, notified_at = $2 WHERE id = $1`, [me.id, told.notify!.at])
  const added = await pool().query(`${REPORT_SELECT} WHERE r.id = $1`, [r.rows[0].id])
  return added.rows[0] ? toReport(added.rows[0]) : null
}

/** Takes a report out; the first report is again the earliest one left, or when the incident was opened. */
export async function removeReport(incidentId: string, reportId: string): Promise<IncidentReport | null> {
  const found = await pool().query(`${REPORT_SELECT} WHERE r.id = $1 AND r.incident_id = $2`, [reportId, incidentId])
  if (!found.rows[0]) return null
  await pool().query(`DELETE FROM support_incident_reports WHERE id = $1`, [reportId])
  await pool().query(
    `UPDATE support_incidents i SET first_reported_at = LEAST(i.created_at, (SELECT min(r.reported_at) FROM support_incident_reports r WHERE r.incident_id = i.id)) WHERE i.id = $1`,
    [incidentId]
  )
  return toReport(found.rows[0])
}

export interface CreateInput {
  title: string
  area: IncidentArea
  detail: string | null
  severity: IncidentSeverity
  ownerId: string | null
}

export async function createIncident(i: CreateInput, actor: Actor): Promise<Incident> {
  const r = await pool().query(
    `INSERT INTO support_incidents (title, area, detail, severity, owner_controller_user_id, created_by_controller_user_id, answered_at)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $5::uuid IS NULL THEN NULL ELSE now() END) RETURNING id`,
    [i.title, i.area, i.detail, i.severity, i.ownerId, actor.id]
  )
  const id = String(r.rows[0].id)
  await addEvent(id, { kind: 'opened', body: i.title, to: i.severity, actor })
  return (await getIncident(id))!
}

export interface IncidentPatch {
  title?: string
  area?: IncidentArea
  detail?: string | null
  severity?: IncidentSeverity
  status?: IncidentStatus
  ownerId?: string | null
}

/**
 * Applies a change and writes one timeline entry per field that moved. Leaving new or getting someone sets when it was
 * first taken up; fixed and closed set their times, closing one that was never fixed does not count as a fix, and a
 * reopen clears both and who was told of the fix (the timeline keeps that notice).
 */
export async function updateIncident(id: string, p: IncidentPatch, actor: Actor): Promise<{ incident: Incident; diff: Record<string, { from: unknown; to: unknown }> } | null> {
  const before = await getIncident(id)
  if (!before) return null
  const diff: Record<string, { from: unknown; to: unknown }> = {}
  const sets: string[] = []
  const args: unknown[] = [id]
  const set = (col: string, v: unknown) => sets.push(`${col} = $${args.push(v)}`)
  const map: [keyof IncidentPatch, string, unknown][] = [
    ['title', 'title', before.title],
    ['area', 'area', before.area],
    ['detail', 'detail', before.detail],
    ['severity', 'severity', before.severity],
    ['status', 'status', before.status],
    ['ownerId', 'owner_controller_user_id', before.ownerId],
  ]
  for (const [key, col, was] of map) {
    if (p[key] === undefined || p[key] === was) continue
    diff[key] = { from: was, to: p[key] }
    set(col, p[key])
  }
  if (!sets.length) return { incident: before, diff }
  const status = p.status ?? before.status
  if (!before.answeredAt && (status !== 'new' || (p.ownerId ?? before.ownerId))) sets.push('answered_at = now()')
  if (diff.status) {
    if (status === 'fixed') sets.push('fixed_at = COALESCE(fixed_at, now())')
    else if (status !== 'closed') sets.push('fixed_at = NULL')
    sets.push(status === 'closed' ? 'closed_at = COALESCE(closed_at, now())' : 'closed_at = NULL')
  }
  const reopened = !!diff.status && status !== 'fixed' && status !== 'closed' && !!before.fixedAt
  if (reopened) sets.push('notified_at = NULL')
  await pool().query(`UPDATE support_incidents SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, args)
  if (reopened) await pool().query(`UPDATE support_incident_reports SET notify_state = NULL, notify_error = NULL, notified_at = NULL WHERE incident_id = $1`, [id])
  const after = (await getIncident(id))!
  for (const key of Object.keys(diff) as (keyof IncidentPatch)[]) {
    const kind: IncidentEventKind = key === 'status' ? 'status' : key === 'severity' ? 'severity' : key === 'ownerId' ? 'owner' : 'edit'
    const text = (v: unknown) => (v == null ? null : String(v).slice(0, 64))
    // An owner change keeps the new owner's name, so the timeline reads the same after they leave.
    const body = kind === 'edit' ? key : kind === 'owner' ? after.ownerName : null
    await addEvent(id, { kind, body, from: text(diff[key].from), to: text(diff[key].to), actor })
  }
  return { incident: (await getIncident(id))!, diff }
}

/** Records how telling one report went. */
export async function markNotified(reportIds: string[], state: NotifyState, error: string | null): Promise<void> {
  if (!reportIds.length) return
  await pool().query(`UPDATE support_incident_reports SET notify_state = $2, notify_error = $3, notified_at = now() WHERE id = ANY($1::uuid[])`, [reportIds, state, error?.slice(0, 300) ?? null])
}

/**
 * Takes reports for one notice, right before it goes out: those not told and not being sent (a send cut off ten minutes
 * ago is free again), and with `since` also those told before it. Returns what this run holds; none, nothing to send.
 */
export async function claimReports(reportIds: string[], since: string | null): Promise<string[]> {
  if (!reportIds.length) return []
  const r = await pool().query<{ id: string }>(
    `UPDATE support_incident_reports SET notify_state = 'sending', notify_error = NULL, notified_at = now()
      WHERE id = ANY($1::uuid[])
        AND (notify_state IS NULL OR notify_state IN ('failed','refused')
          OR (notify_state = 'sending' AND notified_at < now() - interval '10 minutes')
          OR (notify_state = 'sent' AND notified_at < $2::timestamptz))
      RETURNING id`,
    [reportIds, since]
  )
  return r.rows.map(x => String(x.id))
}

/** The database's clock, to compare its own stamps with. */
export async function dbNow(): Promise<string> {
  return String((await pool().query<{ now: string }>(`SELECT now()::text AS now`)).rows[0].now)
}

export async function markIncidentNotified(id: string): Promise<void> {
  await pool().query(`UPDATE support_incidents SET notified_at = now(), updated_at = now() WHERE id = $1`, [id])
}

/** Open incidents with their reports' words, to match a new report against. */
export async function openIncidentsWithText(): Promise<(Incident & { text: string })[]> {
  const r = await pool().query(
    `${SELECT.replace('FROM support_incidents i', `, (SELECT string_agg(left(r.excerpt, 300), ' ') FROM support_incident_reports r WHERE r.incident_id = i.id) AS report_text FROM support_incidents i`)}
     WHERE i.status = ANY($1::text[]) ORDER BY i.updated_at DESC LIMIT 100`,
    [OPEN_STATUSES]
  )
  return r.rows.map(row => ({ ...toIncident(row), text: `${row.title} ${row.area} ${row.detail ?? ''} ${row.report_text ?? ''}` }))
}

/** Conversations already in an open incident: suggestions leave them out. */
export async function reportedConversationIds(): Promise<Set<string>> {
  const r = await pool().query(
    `SELECT r.conversation_id FROM support_incident_reports r JOIN support_incidents i ON i.id = r.incident_id WHERE i.status = ANY($1::text[])`,
    [OPEN_STATUSES]
  )
  return new Set(r.rows.map(x => String(x.conversation_id)))
}
