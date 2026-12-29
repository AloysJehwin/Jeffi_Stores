import { STORE_TZ, type Measure } from './types'

// Task values of the tasks overview (lib/overviews/tasks) the catalog had no measure for: open there means pending or in progress.

const m = (cube: string, id: string, group: string, expr: string, format: Measure['format'], time: string | null, extra: Partial<Measure> = {}): Measure => ({
  id: `${cube}.${id}`,
  cube,
  group,
  expr,
  format,
  time,
  ...extra,
})

const TO_DO = `t.status IN ('pending', 'in_progress')`

export const opsPageMeasures: Measure[] = [
  m('tasks', 'to_do', 'tasks', `COUNT(*) FILTER (WHERE ${TO_DO})`, 'count', null),
  m('tasks', 'past_due', 'tasks', `COUNT(*) FILTER (WHERE ${TO_DO} AND t.due_date < (NOW() AT TIME ZONE ${STORE_TZ})::date)`, 'count', null, { better: 'down' }),
  m('tasks', 'unassigned', 'tasks', `COUNT(*) FILTER (WHERE ${TO_DO} AND t.assigned_to IS NULL)`, 'count', null, { better: 'down' }),
  m('tasks', 'done', 'tasks', `COUNT(*) FILTER (WHERE t.status = 'completed')`, 'count', 'completed'),
  m('tasks', 'done_hours', 'tasks', `AVG(EXTRACT(EPOCH FROM (t.completed_at - t.created_at)) / 3600) FILTER (WHERE t.status = 'completed')`, 'hours', 'completed', { better: 'down' }),
]
