import { TaskError } from './errors'
import { listPeople } from './lookup'
import { getProject } from './projects'
import { activeSprint, getSprint } from './sprints'
import { OPEN, UUID_RE, binder, cardsSql, pool, rows, textMatch, toCard } from './sql'
import { ISSUE_TYPES, PRIORITIES, type BoardPayload, type Sprint } from './types'

// The board: one column per workflow status. A sprint board shows that sprint's issues; with no active sprint (or
// sprint=none) it is a kanban board of every open issue plus those done in the last two weeks. Epics stay off the
// columns and are listed for the swimlanes. Column totals ignore the quick filters (WIP limits count them all).

export interface BoardQuery {
  project?: string | null
  /** 'active' (default), a sprint id, or 'none'. */
  sprint?: string | null
  /** An admin id, 'me' or 'none'. */
  assignee?: string | null
  type?: string | null
  priority?: string | null
  label?: string | null
  q?: string | null
  mine?: boolean
  recent?: boolean
}

const listOf = <T extends string>(raw: string | null | undefined, allowed: readonly T[]): T[] =>
  String(raw ?? '')
    .split(',')
    .map(v => v.trim())
    .filter((v): v is T => (allowed as readonly string[]).includes(v))

export async function getBoard(viewerId: string, query: BoardQuery): Promise<BoardPayload> {
  const project = await getProject(query.project)
  let sprint: Sprint | null = null
  const which = query.sprint?.trim() || 'active'
  if (which === 'active') sprint = await activeSprint(project.id)
  else if (which !== 'none') {
    if (!UUID_RE.test(which)) throw new TaskError(400, 'sprintInvalid')
    sprint = await getSprint(which)
    if (sprint.projectId !== project.id) throw new TaskError(400, 'sprintInvalid')
  }

  const params: unknown[] = []
  const bind = binder(params)
  const base = [`t.project_id = ${bind(project.id)}`, `t.type <> 'epic'`]
  base.push(sprint ? `t.sprint_id = ${bind(sprint.id)}` : `(${OPEN} OR t.completed_at > now() - interval '14 days')`)
  const baseSql = base.join(' AND ')
  const baseParams = [...params]

  const filters: string[] = []
  const assignee = query.assignee?.trim()
  if (query.mine || assignee === 'me') filters.push(`t.assigned_to = ${bind(viewerId)}`)
  else if (assignee === 'none') filters.push('t.assigned_to IS NULL')
  else if (assignee && UUID_RE.test(assignee)) filters.push(`t.assigned_to = ${bind(assignee)}`)
  const types = listOf(query.type, ISSUE_TYPES)
  if (types.length) filters.push(`t.type = ANY(${bind(types)}::text[])`)
  const priorities = listOf(query.priority, PRIORITIES)
  if (priorities.length) filters.push(`t.priority = ANY(${bind(priorities)}::text[])`)
  if (query.label?.trim()) filters.push(`${bind(query.label.trim())} = ANY(t.labels)`)
  if (query.q?.trim()) filters.push(textMatch(query.q, bind))
  if (query.recent) filters.push(`t.updated_at > now() - interval '1 day'`)

  const [cards, totals, epics, people] = await Promise.all([
    rows(pool, cardsSql([baseSql, ...filters].join(' AND '), 't.rank', 1000), params),
    rows<{ status_id: string; n: number }>(pool, `SELECT t.status_id, count(*)::int AS n FROM tasks t WHERE ${baseSql} GROUP BY t.status_id`, baseParams),
    rows<{ id: string; key: string; title: string }>(
      pool,
      `SELECT t.id, p.key || '-' || t.number AS key, t.title FROM tasks t JOIN task_projects p ON p.id = t.project_id
        WHERE t.project_id = $1 AND t.type = 'epic' AND ${OPEN} ORDER BY t.rank`,
      [project.id]
    ),
    listPeople(),
  ])
  const issues = cards.map(toCard)
  const count = new Map(totals.map(r => [r.status_id, r.n]))
  return {
    project,
    sprint,
    columns: project.statuses.map(status => ({ status, issues: issues.filter(i => i.statusId === status.id), total: count.get(status.id) ?? 0 })),
    people,
    epics,
  }
}
