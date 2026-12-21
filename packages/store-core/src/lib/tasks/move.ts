import { logActivity, type ActivityInput } from './activity'
import { TaskError } from './errors'
import { notifyTask } from './notify'
import { assertTransition } from './projects'
import { placeRank } from './rank'
import { cardsSql, findIssue, one, pool, toCard, tx } from './sql'
import type { IssueCard, MoveInput } from './types'
import { watcherIds } from './watchers'

// A board or backlog drag: new status and/or sprint, and a place between two neighbours. The workflow's transitions
// always apply; a full WIP column refuses unless `force`.

export async function moveIssue(actorId: string, ref: string, input: MoveInput & { force?: boolean }): Promise<IssueCard> {
  const out = await tx(async db => {
    const head = await findIssue(ref, db, true)
    const cur = await one(
      db,
      `SELECT t.status_id, t.sprint_id, s.key AS status_key, s.name AS status_name, COALESCE(s.category, 'todo') AS category,
              (SELECT name FROM task_sprints WHERE id = t.sprint_id) AS sprint_name
         FROM tasks t LEFT JOIN task_statuses s ON s.id = t.status_id WHERE t.id = $1`,
      [head.id]
    )
    const sets: string[] = []
    const params: unknown[] = [head.id]
    const set = (col: string, v: unknown) => {
      params.push(v)
      sets.push(`${col} = $${params.length}`)
    }
    const history: ActivityInput[] = []
    const sprintId = input.sprintId === undefined ? cur.sprint_id : input.sprintId

    if (input.sprintId !== undefined && input.sprintId !== cur.sprint_id) {
      let toName: string | null = null
      if (input.sprintId) {
        const sp = await one(db, `SELECT name FROM task_sprints WHERE id = $1 AND project_id = $2 AND state <> 'closed'`, [input.sprintId, head.projectId])
        if (!sp) throw new TaskError(400, 'sprintInvalid')
        toName = sp.name
      }
      set('sprint_id', input.sprintId)
      history.push({ taskId: head.id, actorId, kind: 'field', field: 'sprint', oldValue: cur.sprint_id, newValue: input.sprintId, meta: { fromName: cur.sprint_name, toName } })
    }

    let status: { key: string | null; name: string | null } | null = null
    if (input.statusId && input.statusId !== cur.status_id) {
      const next = await one(db, `SELECT key, name, category, wip_limit FROM task_statuses WHERE id = $1 AND project_id = $2`, [input.statusId, head.projectId])
      if (!next) throw new TaskError(400, 'statusInvalid')
      await assertTransition(db, cur.status_id, input.statusId)
      if (next.wip_limit != null && !input.force) {
        // Within the sprint the issue lands in, else the whole project (a kanban board).
        const n = await one<{ n: number }>(
          db,
          `SELECT count(*)::int AS n FROM tasks WHERE status_id = $1 AND id <> $2 AND ($3::uuid IS NULL OR sprint_id = $3)`,
          [input.statusId, head.id, sprintId]
        )
        if (n!.n >= Number(next.wip_limit)) throw new TaskError(409, 'wipFull', { limit: Number(next.wip_limit) }, 'wip')
      }
      set('status_id', input.statusId)
      if (next.category === 'done' && cur.category !== 'done') set('completed_by', actorId)
      history.push({
        taskId: head.id,
        actorId,
        kind: 'field',
        field: 'status',
        oldValue: cur.status_id,
        newValue: input.statusId,
        meta: { fromKey: cur.status_key, fromName: cur.status_name, toKey: next.key, toName: next.name },
      })
      status = { key: next.key, name: next.name }
    }

    const rank = await placeRank(db, head.projectId, head.id, input.beforeId, input.afterId)
    if (rank != null) set('rank', rank)
    if (sets.length) await db.query(`UPDATE tasks SET ${sets.join(', ')} WHERE id = $1`, params)
    await logActivity(db, history)
    return { head, status }
  })
  if (out.status) await notifyTask('status', { id: out.head.id, key: out.head.key, title: out.head.title }, await watcherIds(out.head.id), { actorId, status: out.status })
  return toCard(await one(pool, cardsSql('t.id = $1'), [out.head.id]))
}
