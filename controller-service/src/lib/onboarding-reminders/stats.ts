import { controlPlanePool } from '@/lib/tenant-registry'

// Numbers for the "Unfinished sign-up reminders" entry under Marketing > Campaigns > Automatic. "Finished setup": the
// owner submitted onboarding or got a store after that reminder went out.

export interface ReminderCounts {
  sent: number
  owners: number
  opened: number
  clicked: number
  finished: number
  unsubscribed: number
}

export interface ReminderRecipient {
  id: string
  owner_id: string
  name: string | null
  email: string
  reminder_number: number
  sent_at: string
  opened_at: string | null
  clicked_at: string | null
  unsubscribed_at: string | null
  finished: boolean
}

const FINISHED = `(EXISTS (SELECT 1 FROM onboarding_drafts d WHERE d.owner_id = r.owner_id AND d.status = 'submitted' AND d.updated_at > r.sent_at)
                   OR EXISTS (SELECT 1 FROM owner_tenants ot WHERE ot.owner_id = r.owner_id AND ot.created_at > r.sent_at))`

/** Counts for the last `days` days, or since the start when days is null. */
export async function reminderCounts(days: number | null): Promise<ReminderCounts> {
  const q = await controlPlanePool().query(
    `SELECT count(*)::int AS sent, count(DISTINCT x.owner_id)::int AS owners,
            count(*) FILTER (WHERE x.opened_at IS NOT NULL)::int AS opened,
            count(*) FILTER (WHERE x.clicked_at IS NOT NULL)::int AS clicked,
            count(DISTINCT x.owner_id) FILTER (WHERE x.finished)::int AS finished,
            count(*) FILTER (WHERE x.unsubscribed_at IS NOT NULL)::int AS unsubscribed
       FROM (SELECT r.owner_id, r.opened_at, r.clicked_at, r.unsubscribed_at, ${FINISHED} AS finished
               FROM onboarding_reminders r
              WHERE $1::int IS NULL OR r.sent_at >= now() - ($1::int * interval '1 day')) x`,
    [days]
  )
  const row = q.rows[0] ?? {}
  const n = (k: keyof ReminderCounts) => Number(row[k] ?? 0)
  return { sent: n('sent'), owners: n('owners'), opened: n('opened'), clicked: n('clicked'), finished: n('finished'), unsubscribed: n('unsubscribed') }
}

/** Newest first; q matches the owner's name or email. */
export async function listReminderRecipients(o: { q: string; limit: number; offset: number }): Promise<{ rows: ReminderRecipient[]; total: number }> {
  const like = o.q ? `%${o.q.replace(/[\\%_]/g, c => `\\${c}`)}%` : null
  const where = `($1::text IS NULL OR w.email ILIKE $1 OR w.name ILIKE $1)`
  const pool = controlPlanePool()
  const [rows, total] = await Promise.all([
    pool.query(
      `SELECT r.id, r.owner_id, w.name, w.email, r.reminder_number, r.sent_at, r.opened_at, r.clicked_at, r.unsubscribed_at, ${FINISHED} AS finished
         FROM onboarding_reminders r JOIN owners w ON w.id = r.owner_id
        WHERE ${where} ORDER BY r.sent_at DESC, r.id LIMIT $2 OFFSET $3`,
      [like, o.limit, o.offset]
    ),
    pool.query(`SELECT count(*)::int AS n FROM onboarding_reminders r JOIN owners w ON w.id = r.owner_id WHERE ${where}`, [like]),
  ])
  return { rows: rows.rows, total: Number(total.rows[0]?.n ?? 0) }
}
