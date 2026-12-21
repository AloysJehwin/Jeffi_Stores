import { logActivity } from './activity'
import { TaskError, pgToTaskError } from './errors'
import { findIssue, one, pool, rows, type Db } from './sql'
import type { IssueLink, LinkKind } from './types'

// Issue links read from from_task_id: "A blocks B". The other side sees the same row as inward.

const SELECT = `SELECT l.id, l.kind, CASE WHEN l.from_task_id = $1 THEN 'outward' ELSE 'inward' END AS direction,
    o.id AS other_id, op.key || '-' || o.number AS other_key, o.title, o.type, o.priority,
    COALESCE(os.category, CASE o.status WHEN 'pending' THEN 'todo' WHEN 'in_progress' THEN 'in_progress' ELSE 'done' END) AS category
  FROM task_links l
  JOIN tasks o ON o.id = CASE WHEN l.from_task_id = $1 THEN l.to_task_id ELSE l.from_task_id END
  JOIN task_projects op ON op.id = o.project_id
  LEFT JOIN task_statuses os ON os.id = o.status_id`

const toLink = (r: any): IssueLink => ({
  id: r.id,
  kind: r.kind,
  direction: r.direction,
  issue: { id: r.other_id, key: r.other_key, title: r.title, type: r.type, statusCategory: r.category, priority: r.priority },
})

export async function listLinks(taskId: string, db: Db = pool): Promise<IssueLink[]> {
  return (await rows(db, `${SELECT} WHERE l.from_task_id = $1 OR l.to_task_id = $1 ORDER BY l.kind, l.created_at`, [taskId])).map(toLink)
}

/** Links `ref` to `toRef`; outward: ref does `kind` to the other (blocks it), inward: the other does it to ref. */
export async function addLink(actorId: string, ref: string, input: { kind: LinkKind; toRef: string; direction?: 'outward' | 'inward' }): Promise<IssueLink> {
  const [a, b] = await Promise.all([findIssue(ref), findIssue(input.toRef)])
  if (a.id === b.id) throw new TaskError(400, 'linkSelf')
  const [from, to] = input.direction === 'inward' ? [b, a] : [a, b]
  const r = await one<{ id: string }>(pool, `INSERT INTO task_links (from_task_id, to_task_id, kind, created_by) VALUES ($1, $2, $3, $4) RETURNING id`, [
    from.id,
    to.id,
    input.kind,
    actorId,
  ]).catch(err => pgToTaskError(err, 'linkExists'))
  await logActivity(pool, [
    { taskId: from.id, actorId, kind: 'link', newValue: to.id, meta: { action: 'add', kind: input.kind, direction: 'outward', key: to.key } },
    { taskId: to.id, actorId, kind: 'link', newValue: from.id, meta: { action: 'add', kind: input.kind, direction: 'inward', key: from.key } },
  ])
  const link = await one(pool, `${SELECT} WHERE l.id = $2`, [a.id, r!.id])
  return toLink(link)
}

export async function deleteLink(actorId: string, id: string): Promise<void> {
  const r = await one<{ from_task_id: string; to_task_id: string; kind: string }>(pool, `DELETE FROM task_links WHERE id = $1 RETURNING from_task_id, to_task_id, kind`, [id])
  if (!r) throw new TaskError(404, 'linkNotFound')
  await logActivity(pool, [
    { taskId: r.from_task_id, actorId, kind: 'link', oldValue: r.to_task_id, meta: { action: 'remove', kind: r.kind, direction: 'outward' } },
    { taskId: r.to_task_id, actorId, kind: 'link', oldValue: r.from_task_id, meta: { action: 'remove', kind: r.kind, direction: 'inward' } },
  ])
}
