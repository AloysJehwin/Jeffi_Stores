import { recentActivity } from './activity'
import { defaultProjectId, getProject } from './projects'
import { activeSprint } from './sprints'
import { CATEGORY, NAME, OPEN, PRIORITY_ORDER, STORE_TODAY, STORE_TZ, cardsSql, one, person, pool, rows, toCard } from './sql'
import type { DashboardPayload, Sprint } from './types'

// The dashboard gadgets. Assigned, due soon and overdue are the viewer's own; the rest cover one project, or every
// project when none is picked (the burndown then follows the default project's active sprint).

const DAY_MS = 86_400_000
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS)

/** Remaining work per day of the sprint up to today: story points if any issue has them, else issue count. */
export async function sprintBurndown(sprint: Sprint): Promise<{ date: string; remaining: number; ideal: number }[]> {
  const today = (await one<{ d: string }>(pool, `SELECT to_char(${STORE_TODAY}, 'YYYY-MM-DD') AS d`))!.d
  const start = sprint.startDate ?? sprint.startedAt?.slice(0, 10) ?? today
  const end = sprint.endDate ?? addDays(start, 13)
  const issues = await rows<{ points: number | null; done_day: string | null }>(
    pool,
    `SELECT t.story_points::float8 AS points, to_char((t.completed_at AT TIME ZONE ${STORE_TZ})::date, 'YYYY-MM-DD') AS done_day
       FROM tasks t WHERE t.sprint_id = $1 AND t.type NOT IN ('epic', 'subtask')`,
    [sprint.id]
  )
  const usePoints = issues.some(i => i.points != null && Number(i.points) > 0)
  const weight = (i: { points: number | null }) => (usePoints ? Number(i.points ?? 0) : 1)
  const total = issues.reduce((s, i) => s + weight(i), 0)
  const span = Math.max(daysBetween(start, end), 1)
  const last = today < end ? today : end
  const points: { date: string; remaining: number; ideal: number }[] = []
  for (let d = start, i = 0; d <= last && i <= 366; d = addDays(d, 1), i++) {
    const remaining = issues.reduce((s, x) => s + (x.done_day && x.done_day <= d ? 0 : weight(x)), 0)
    points.push({ date: d, remaining, ideal: Math.max(Math.round(total * (1 - i / span) * 10) / 10, 0) })
  }
  return points
}

export async function getDashboard(viewerId: string, query: { project?: string | null; days?: number }): Promise<DashboardPayload> {
  const projectId = query.project ? (await getProject(query.project)).id : null
  const days = Math.min(Math.max(Math.round(query.days ?? 30), 7), 180)
  const scope = '($1::uuid IS NULL OR t.project_id = $1)'
  const mine = `t.assigned_to = $1 AND ${OPEN}`
  const sprint = await activeSprint(projectId ?? (await defaultProjectId()))

  const [assigned, dueSoon, overdue, createdResolved, workload, statusPie, activity, burndown] = await Promise.all([
    rows(pool, cardsSql(mine, `${PRIORITY_ORDER}, t.due_date NULLS LAST, t.rank`, 20), [viewerId]),
    rows(pool, cardsSql(`${mine} AND t.due_date BETWEEN ${STORE_TODAY} AND ${STORE_TODAY} + 7`, 't.due_date, t.rank', 20), [viewerId]),
    rows(pool, cardsSql(`${mine} AND t.due_date < ${STORE_TODAY}`, 't.due_date, t.rank', 20), [viewerId]),
    rows<{ date: string; created: number; resolved: number }>(
      pool,
      `WITH days AS (SELECT generate_series((${STORE_TODAY} - ($2::int - 1))::timestamp, ${STORE_TODAY}::timestamp, interval '1 day')::date AS d),
            c AS (SELECT (t.created_at AT TIME ZONE ${STORE_TZ})::date AS d, count(*)::int AS n FROM tasks t
                   WHERE ${scope} AND t.created_at > now() - make_interval(days => $2::int + 1) GROUP BY 1),
            r AS (SELECT (t.completed_at AT TIME ZONE ${STORE_TZ})::date AS d, count(*)::int AS n FROM tasks t
                   WHERE ${scope} AND t.completed_at > now() - make_interval(days => $2::int + 1) GROUP BY 1)
       SELECT to_char(days.d, 'YYYY-MM-DD') AS date, COALESCE(c.n, 0) AS created, COALESCE(r.n, 0) AS resolved
         FROM days LEFT JOIN c ON c.d = days.d LEFT JOIN r ON r.d = days.d ORDER BY days.d`,
      [projectId, days]
    ),
    rows<{ assigned_to: string | null; name: string | null; open: number; overdue: number }>(
      pool,
      `SELECT t.assigned_to, ${NAME('u')} AS name, count(*)::int AS open, count(*) FILTER (WHERE t.due_date < ${STORE_TODAY})::int AS overdue
         FROM tasks t LEFT JOIN admins a ON a.id = t.assigned_to LEFT JOIN users u ON u.id = a.user_id
        WHERE ${scope} AND ${OPEN} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20`,
      [projectId]
    ),
    rows<{ category: string; count: number }>(
      pool,
      `SELECT ${CATEGORY} AS category, count(*)::int AS count FROM tasks t LEFT JOIN task_statuses s ON s.id = t.status_id
        WHERE ${scope} AND (${OPEN} OR t.completed_at > now() - make_interval(days => $2::int)) GROUP BY 1`,
      [projectId, days]
    ),
    recentActivity(projectId, 30),
    sprint ? sprintBurndown(sprint) : Promise.resolve(null),
  ])

  return {
    assigned: assigned.map(toCard),
    dueSoon: dueSoon.map(toCard),
    overdue: overdue.map(toCard),
    createdResolved: createdResolved.map(r => ({ date: r.date, created: Number(r.created), resolved: Number(r.resolved) })),
    burndown: sprint && burndown ? { sprint, points: burndown } : null,
    workload: workload.map(w => ({ assignee: person(w.assigned_to, w.name), open: Number(w.open), overdue: Number(w.overdue) })),
    statusPie: ['todo', 'in_progress', 'done'].map(category => ({
      category: category as 'todo' | 'in_progress' | 'done',
      count: Number(statusPie.find(s => s.category === category)?.count ?? 0),
    })),
    activity,
  }
}
