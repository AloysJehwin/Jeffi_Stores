import { query, queryMany } from '@/lib/shared/db'
import { TeamError } from '../errors'
import type { ActivityEvent, ActivitySystem, ActivityView } from './types'

const CHUNK = 100
const COLS = 10

/** Inserts new events; ones already stored (same system and external id) are left alone. Returns how many were new. */
export async function saveEvents(events: ActivityEvent[]): Promise<number> {
  let added = 0
  for (let i = 0; i < events.length; i += CHUNK) {
    const part = events.slice(i, i + CHUNK)
    const params: unknown[] = []
    const values = part.map((e, n) => {
      params.push(e.userId, e.system, e.externalId, e.occurredAt, e.actor, e.action, e.target, e.summary, e.sourceIp, JSON.stringify(e.details ?? {}))
      const b = n * COLS
      return `(${Array.from({ length: COLS }, (_, k) => `$${b + k + 1}${k === 9 ? '::jsonb' : ''}`).join(', ')})`
    })
    const r = await query(
      `INSERT INTO team_activity_events (user_id, system, external_id, occurred_at, actor, action, target, summary, source_ip, details)
       VALUES ${values.join(', ')} ON CONFLICT (system, external_id) DO NOTHING`,
      params
    )
    added += r.rowCount ?? 0
  }
  return added
}

export interface ActivityFilter {
  system?: ActivityView
  userId?: string
  from?: string
  to?: string
  cursor?: string
  limit?: number
}
export interface ActivityRow {
  id: string
  user_id: string
  user_email: string
  user_name: string | null
  system: ActivityView
  occurred_at: string
  actor: string
  action: string
  target: string | null
  summary: string
  source_ip: string | null
}

export const encodeCursor = (occurredAt: string, id: string) => Buffer.from(JSON.stringify([occurredAt, id])).toString('base64url')
export function decodeCursor(c: string): [string, string] {
  try {
    const v = JSON.parse(Buffer.from(c, 'base64url').toString('utf8'))
    if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'string' && !Number.isNaN(Date.parse(v[0]))) return [v[0], v[1]]
  } catch {}
  throw new TeamError(400, 'Invalid cursor.')
}

export const clampLimit = (n: unknown) => Math.min(100, Math.max(1, Number.isFinite(Number(n)) && Number(n) > 0 ? Math.floor(Number(n)) : 50))

// Provider events (cached by the cron) and the controller's own record of dev credential use.
const EVENTS = `(
  SELECT id, user_id, system, occurred_at, actor, action, target, summary, source_ip FROM team_activity_events
  UNION ALL
  SELECT id, actor_id, 'devcreds', created_at, COALESCE(actor_email, ''), action, metadata->>'machine', summary, ip_address
    FROM controller_audit_log WHERE entity_type IN ('dev_credential', 'dev_device') AND actor_id IS NOT NULL
)`

/** Newest first; keyset pagination on (occurred_at, id). */
export async function listActivity(f: ActivityFilter = {}): Promise<{ events: ActivityRow[]; nextCursor: string | null }> {
  const limit = clampLimit(f.limit)
  const where: string[] = []
  const p: unknown[] = []
  const add = (sql: string, v: unknown) => {
    p.push(v)
    where.push(sql.replace('?', `$${p.length}`))
  }
  if (f.system) add('e.system = ?', f.system)
  if (f.userId) add('e.user_id = ?', f.userId)
  if (f.from) add('e.occurred_at >= ?::timestamptz', f.from)
  if (f.to) add('e.occurred_at <= ?::timestamptz', f.to)
  if (f.cursor) {
    const [at, id] = decodeCursor(f.cursor)
    p.push(at, id)
    where.push(`(e.occurred_at, e.id) < ($${p.length - 1}::timestamptz, $${p.length}::uuid)`)
  }
  p.push(limit + 1)
  const rows = await queryMany(
    `SELECT e.id, e.user_id, u.email AS user_email, u.name AS user_name, e.system, e.occurred_at, e.actor, e.action, e.target, e.summary, e.source_ip
     FROM ${EVENTS} e JOIN controller_users u ON u.id = e.user_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY e.occurred_at DESC, e.id DESC LIMIT $${p.length}`,
    p
  )
  const page = rows.slice(0, limit).map(r => ({ ...r, occurred_at: new Date(r.occurred_at).toISOString() }) as ActivityRow)
  const last = page[page.length - 1]
  return { events: page, nextCursor: rows.length > limit && last ? encodeCursor(last.occurred_at, last.id) : null }
}

export interface CursorRow {
  system: ActivitySystem
  source: string
  last_event_at: string | null
  last_run_at: string | null
  last_error: string | null
}

export const readCursors = () => queryMany<CursorRow>(`SELECT system, source, last_event_at, last_run_at, last_error FROM team_activity_cursors ORDER BY system, source`)

export async function getCursor(system: ActivitySystem, source: string): Promise<Date | null> {
  const rows = await queryMany<{ last_event_at: string | null }>(`SELECT last_event_at FROM team_activity_cursors WHERE system = $1 AND source = $2`, [system, source])
  return rows[0]?.last_event_at ? new Date(rows[0].last_event_at) : null
}

/** Records a run; a null lastEventAt keeps the old cursor, and the error is trimmed to 500 characters. */
export async function setCursor(system: ActivitySystem, source: string, lastEventAt: string | null, error: string | null): Promise<void> {
  await query(
    `INSERT INTO team_activity_cursors (system, source, last_event_at, last_run_at, last_error, updated_at)
     VALUES ($1, $2, $3::timestamptz, now(), $4, now())
     ON CONFLICT (system, source) DO UPDATE SET last_event_at = COALESCE(EXCLUDED.last_event_at, team_activity_cursors.last_event_at),
       last_run_at = now(), last_error = EXCLUDED.last_error, updated_at = now()`,
    [system, source, lastEventAt, error ? error.slice(0, 500) : null]
  )
}

/** Managed members by lowercase GitHub login (profile and GitHub grants). */
export async function githubMembers(): Promise<Map<string, string>> {
  const rows = await queryMany<{ k: string; user_id: string }>(
    `SELECT lower(login) AS k, user_id FROM (
       SELECT github_login AS login, id AS user_id FROM controller_users WHERE github_login IS NOT NULL
       UNION SELECT external_ref->>'login', user_id FROM access_grants WHERE connector = 'github' AND external_ref->>'login' IS NOT NULL
     ) t WHERE login IS NOT NULL`
  )
  return new Map(rows.map(r => [r.k, r.user_id]))
}

/** Grants that were ever activated, keyed by the lowercase external_ref field (Azure principalId, AWS userName). */
export async function grantMembers(connector: 'azure' | 'aws', field: 'principalId' | 'userName'): Promise<Map<string, string>> {
  const rows = await queryMany<{ k: string; user_id: string }>(
    `SELECT DISTINCT lower(external_ref->>$2) AS k, user_id FROM access_grants WHERE connector = $1 AND activated_at IS NOT NULL AND external_ref->>$2 IS NOT NULL`,
    [connector, field]
  )
  return new Map(rows.map(r => [r.k, r.user_id]))
}

/** Drops events older than this many days. */
export async function purgeActivity(days = 180): Promise<number> {
  const r = await query(`DELETE FROM team_activity_events WHERE occurred_at < now() - ($1::int * interval '1 day')`, [days])
  return r.rowCount ?? 0
}
