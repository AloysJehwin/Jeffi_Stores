import { logActivity } from './activity'
import { NAME, findIssue, pool, rows, type Db } from './sql'
import type { Person } from './types'

// Watchers hear about comments and status changes. Reporter, assignee and commenters are added for them.

/** Adds people as watchers, quietly (no history row); unknown or empty ids are skipped. */
export async function addWatchers(db: Db, taskId: string, adminIds: (string | null | undefined)[]): Promise<void> {
  const ids = [...new Set(adminIds.filter((v): v is string => !!v))]
  if (!ids.length) return
  await db.query(
    `INSERT INTO task_watchers (task_id, admin_id) SELECT $1, a.id FROM admins a WHERE a.id = ANY($2::uuid[]) ON CONFLICT DO NOTHING`,
    [taskId, ids]
  )
}

export async function listWatchers(taskId: string, db: Db = pool): Promise<Person[]> {
  return rows<Person>(
    db,
    `SELECT a.id, ${NAME('u')} AS name FROM task_watchers w JOIN admins a ON a.id = w.admin_id JOIN users u ON u.id = a.user_id
      WHERE w.task_id = $1 ORDER BY w.created_at`,
    [taskId]
  )
}

export async function watcherIds(taskId: string, db: Db = pool): Promise<string[]> {
  return (await rows<{ admin_id: string }>(db, `SELECT admin_id FROM task_watchers WHERE task_id = $1`, [taskId])).map(r => r.admin_id)
}

/** The caller starts (true) or stops watching. */
export async function setWatching(adminId: string, ref: string, on: boolean): Promise<{ watching: boolean }> {
  const issue = await findIssue(ref)
  const r = on
    ? await pool.query(`INSERT INTO task_watchers (task_id, admin_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [issue.id, adminId])
    : await pool.query(`DELETE FROM task_watchers WHERE task_id = $1 AND admin_id = $2`, [issue.id, adminId])
  if (r.rowCount) await logActivity(pool, [{ taskId: issue.id, actorId: adminId, kind: 'watcher', meta: { action: on ? 'add' : 'remove', adminId } }])
  return { watching: on }
}
