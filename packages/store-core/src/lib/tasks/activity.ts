import { ADMIN_NAME, findIssue, iso, person, pool, rows, type Db } from './sql'
import type { ActivityEntry, ActivityKind } from './types'

// The issue history: one row per changed field, plus one per comment, attachment, link, worklog, record and watcher.

export interface ActivityInput {
  taskId: string
  actorId: string | null
  kind: ActivityKind
  field?: string | null
  oldValue?: string | null
  newValue?: string | null
  meta?: Record<string, unknown>
}

export async function logActivity(db: Db, entries: ActivityInput[]): Promise<void> {
  if (!entries.length) return
  const data = entries.map(e => ({
    task_id: e.taskId,
    actor_id: e.actorId,
    kind: e.kind,
    field: e.field ?? null,
    old_value: e.oldValue ?? null,
    new_value: e.newValue ?? null,
    meta: e.meta ?? {},
  }))
  await db.query(
    `INSERT INTO task_activity (task_id, actor_id, kind, field, old_value, new_value, meta)
     SELECT x.task_id, x.actor_id, x.kind, x.field, x.old_value, x.new_value, COALESCE(x.meta, '{}'::jsonb)
       FROM jsonb_to_recordset($1::jsonb) AS x(task_id uuid, actor_id uuid, kind text, field text, old_value text, new_value text, meta jsonb)`,
    [JSON.stringify(data)]
  )
}

const SELECT = `SELECT ac.id, ac.task_id, p.key || '-' || t.number AS issue_key, t.title, ac.actor_id, ${ADMIN_NAME('ac.actor_id')} AS actor_name,
    ac.kind, ac.field, ac.old_value, ac.new_value, ac.meta, ac.created_at
  FROM task_activity ac JOIN tasks t ON t.id = ac.task_id JOIN task_projects p ON p.id = t.project_id`

function toEntry(r: any): ActivityEntry {
  return {
    id: r.id,
    taskId: r.task_id,
    issueKey: r.issue_key,
    issueTitle: r.title,
    actor: person(r.actor_id, r.actor_name),
    kind: r.kind,
    field: r.field ?? null,
    oldValue: r.old_value ?? null,
    newValue: r.new_value ?? null,
    meta: r.meta ?? {},
    createdAt: iso(r.created_at) ?? '',
  }
}

/** One issue's history, oldest first. */
export async function listActivity(ref: string): Promise<ActivityEntry[]> {
  const issue = await findIssue(ref)
  return (await rows(pool, `${SELECT} WHERE ac.task_id = $1 ORDER BY ac.created_at, ac.id LIMIT 1000`, [issue.id])).map(toEntry)
}

/** The latest activity, newest first, for one project or all of them. */
export async function recentActivity(projectId: string | null, limit = 30, db: Db = pool): Promise<ActivityEntry[]> {
  return (await rows(db, `${SELECT} WHERE ($1::uuid IS NULL OR t.project_id = $1) ORDER BY ac.created_at DESC LIMIT ${Math.min(Math.max(limit, 1), 200)}`, [projectId])).map(toEntry)
}
