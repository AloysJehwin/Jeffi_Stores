import { TaskError } from './errors'
import { notifyTask } from './notify'
import { STORE_TODAY, STORE_TZ, findIssue, iso, one, pool, rows } from './sql'
import type { Reminder } from './types'

// "Remind me" rows (each admin only sees and removes their own) and the 5-minute cron that delivers them, plus the
// due-soon notice to the assignee.

const toReminder = (r: any): Reminder => ({ id: r.id, taskId: r.task_id, remindAt: iso(r.remind_at) ?? '', note: r.note ?? null, sentAt: iso(r.sent_at) })

export async function listReminders(adminId: string, ref: string): Promise<Reminder[]> {
  const issue = await findIssue(ref)
  return (await rows(pool, `SELECT id, task_id, remind_at, note, sent_at FROM task_reminders WHERE task_id = $1 AND admin_id = $2 ORDER BY remind_at`, [issue.id, adminId])).map(toReminder)
}

export async function addReminder(adminId: string, ref: string, input: { remindAt: string; note?: string | null }): Promise<Reminder> {
  const issue = await findIssue(ref)
  const r = await one(pool, `INSERT INTO task_reminders (task_id, admin_id, remind_at, note) VALUES ($1, $2, $3, $4) RETURNING id, task_id, remind_at, note, sent_at`, [
    issue.id,
    adminId,
    input.remindAt,
    input.note?.trim().slice(0, 255) || null,
  ])
  return toReminder(r)
}

export async function deleteReminder(adminId: string, id: string): Promise<void> {
  const r = await pool.query(`DELETE FROM task_reminders WHERE id = $1 AND admin_id = $2`, [id, adminId])
  if (!r.rowCount) throw new TaskError(404, 'reminderNotFound')
}

const KEY = `(SELECT p.key FROM task_projects p WHERE p.id = t.project_id) || '-' || t.number`
// Due-soon notices wait for the working day instead of going out at midnight.
const DUE_FROM_HOUR = 8

/** Delivers reminders that are due and tells assignees about issues due today or tomorrow (once per due date). */
export async function runTaskReminders(): Promise<{ reminders: number; dueSoon: number }> {
  // Claimed before sending, so an overlapping run can't send them twice.
  const due = await rows<{ id: string; task_id: string; admin_id: string; note: string | null; key: string; title: string }>(
    pool,
    `UPDATE task_reminders r SET sent_at = now()
       FROM tasks t
      WHERE t.id = r.task_id
        AND r.id IN (SELECT id FROM task_reminders WHERE sent_at IS NULL AND remind_at <= now() ORDER BY remind_at LIMIT 200 FOR UPDATE SKIP LOCKED)
      RETURNING r.id, r.task_id, r.admin_id, r.note, ${KEY} AS key, t.title`
  )
  for (const r of due) await notifyTask('reminder', { id: r.task_id, key: r.key, title: r.title }, [r.admin_id], { body: r.note })

  let soon: { id: string; assigned_to: string; key: string; title: string; today: boolean }[] = []
  const hour = (await one<{ h: number }>(pool, `SELECT extract(hour FROM now() AT TIME ZONE ${STORE_TZ})::int AS h`))!.h
  if (hour >= DUE_FROM_HOUR) {
    soon = await rows(
      pool,
      `UPDATE tasks t SET due_notified_on = t.due_date
        WHERE t.id IN (SELECT id FROM tasks
                        WHERE status IN ('pending', 'in_progress') AND assigned_to IS NOT NULL
                          AND due_date BETWEEN ${STORE_TODAY} AND ${STORE_TODAY} + 1
                          AND due_notified_on IS DISTINCT FROM due_date
                        LIMIT 500 FOR UPDATE SKIP LOCKED)
        RETURNING t.id, t.assigned_to, ${KEY} AS key, t.title, t.due_date = ${STORE_TODAY} AS today`
    )
    for (const t of soon) await notifyTask(t.today ? 'due_today' : 'due_tomorrow', { id: t.id, key: t.key, title: t.title }, [t.assigned_to])
  }
  return { reminders: due.length, dueSoon: soon.length }
}
