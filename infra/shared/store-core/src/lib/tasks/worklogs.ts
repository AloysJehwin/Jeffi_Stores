import { logActivity } from './activity'
import { TaskError } from './errors'
import { NAME, findIssue, iso, one, person, pool, rows, tx } from './sql'
import type { Worklog } from './types'

// Time spent. Each log adds to tasks.spent_minutes and takes the same off the remaining estimate unless a new remaining
// is given; deleting one gives the time back to spent only.

const SELECT = `SELECT w.id, w.admin_id, ${NAME('u')} AS admin_name, w.minutes, w.started_at, w.note, w.created_at
  FROM task_worklogs w LEFT JOIN admins a ON a.id = w.admin_id LEFT JOIN users u ON u.id = a.user_id`

const toWorklog = (r: any): Worklog => ({
  id: r.id,
  admin: person(r.admin_id, r.admin_name),
  minutes: Number(r.minutes),
  startedAt: iso(r.started_at) ?? '',
  note: r.note ?? null,
  createdAt: iso(r.created_at) ?? '',
})

export async function listWorklogs(ref: string): Promise<Worklog[]> {
  const issue = await findIssue(ref)
  return (await rows(pool, `${SELECT} WHERE w.task_id = $1 ORDER BY w.started_at DESC, w.created_at DESC`, [issue.id])).map(toWorklog)
}

export interface WorklogInput {
  minutes: number
  startedAt?: string | null
  note?: string | null
  remainingMinutes?: number | null
}

export async function addWorklog(actorId: string, ref: string, input: WorklogInput): Promise<Worklog> {
  const id = await tx(async db => {
    const issue = await findIssue(ref, db, true)
    const r = await one<{ id: string }>(
      db,
      `INSERT INTO task_worklogs (task_id, admin_id, minutes, started_at, note) VALUES ($1, $2, $3, COALESCE($4::timestamptz, now()), $5) RETURNING id`,
      [issue.id, actorId, input.minutes, input.startedAt ?? null, input.note?.trim() || null]
    )
    await db.query(
      `UPDATE tasks SET spent_minutes = spent_minutes + $2,
              remaining_minutes = CASE WHEN $3 THEN $4::int WHEN remaining_minutes IS NULL THEN NULL ELSE GREATEST(remaining_minutes - $2, 0) END
        WHERE id = $1`,
      [issue.id, input.minutes, input.remainingMinutes !== undefined, input.remainingMinutes ?? null]
    )
    await logActivity(db, [{ taskId: issue.id, actorId, kind: 'worklog', newValue: String(input.minutes), meta: { action: 'add', worklogId: r!.id } }])
    return r!.id
  })
  return toWorklog(await one(pool, `${SELECT} WHERE w.id = $1`, [id]))
}

/** The logger removes their own entry; a manager (`manage`) removes anyone's. */
export async function deleteWorklog(actorId: string, id: string, manage: boolean): Promise<void> {
  await tx(async db => {
    const r = await one<{ task_id: string; admin_id: string | null; minutes: number }>(db, `SELECT task_id, admin_id, minutes FROM task_worklogs WHERE id = $1 FOR UPDATE`, [id])
    if (!r) throw new TaskError(404, 'worklogNotFound')
    if (r.admin_id !== actorId && !manage) throw new TaskError(403, 'worklogNotYours')
    await db.query(`DELETE FROM task_worklogs WHERE id = $1`, [id])
    await db.query(`UPDATE tasks SET spent_minutes = GREATEST(spent_minutes - $2, 0) WHERE id = $1`, [r.task_id, r.minutes])
    await logActivity(db, [{ taskId: r.task_id, actorId, kind: 'worklog', oldValue: String(r.minutes), meta: { action: 'remove', worklogId: id } }])
  })
}
