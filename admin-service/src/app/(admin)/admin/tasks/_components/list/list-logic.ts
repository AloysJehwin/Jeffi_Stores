import type { IssueType, Priority, Sprint, StatusCategory, TaskProject, TaskStatus } from '@/lib/tasks/types'

// Pure helpers for the issue list: the API row as the table reads it, and the bulk bar's choices.

/** GET /api/admin/tasks row; later fields are read when the route sends them. */
export interface ApiTaskRow {
  id: string
  key?: string | null
  type?: IssueType | null
  title: string
  statusId?: string | null
  statusCategory?: StatusCategory | null
  projectId?: string | null
  priority: Priority
  status?: string | null
  due_date?: string | null
  dueDate?: string | null
  assigned_to?: string | null
  assigned_username?: string | null
  customer_first_name?: string | null
  customer_last_name?: string | null
  customer_email?: string | null
  created_at?: string | null
  labels?: string[] | null
  sprintId?: string | null
  sprint_id?: string | null
  sprintName?: string | null
  updatedAt?: string | null
  updated_at?: string | null
}

export interface ListRow {
  id: string
  key: string
  type: IssueType
  title: string
  statusId: string | null
  category: StatusCategory
  projectId: string | null
  priority: Priority
  assignee: { id: string; name: string } | null
  dueDate: string | null
  sprintId: string | null
  sprintName: string | null
  labels: string[]
  updatedAt: string | null
  customer: string | null
}

const pad = (n: number) => String(n).padStart(2, '0')

/** A due date as YYYY-MM-DD: plain dates pass, a midnight UTC instant is that day, any other instant is the local day. */
export function dayOf(raw: string | null | undefined): string | null {
  if (!raw) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  if (/^\d{4}-\d{2}-\d{2}T00:00:00(\.0+)?Z$/.test(raw)) return raw.slice(0, 10)
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const LEGACY_CATEGORY: Record<string, StatusCategory> = { pending: 'todo', in_progress: 'in_progress', completed: 'done', cancelled: 'done' }

export function toListRow(r: ApiTaskRow): ListRow {
  const customer = `${r.customer_first_name ?? ''} ${r.customer_last_name ?? ''}`.trim() || r.customer_email || null
  return {
    id: r.id,
    key: r.key ?? '',
    type: r.type ?? 'task',
    title: r.title,
    statusId: r.statusId ?? null,
    category: r.statusCategory ?? LEGACY_CATEGORY[r.status ?? ''] ?? 'todo',
    projectId: r.projectId ?? null,
    priority: r.priority,
    assignee: r.assigned_to ? { id: r.assigned_to, name: r.assigned_username ?? '' } : null,
    dueDate: dayOf(r.dueDate ?? r.due_date),
    sprintId: r.sprintId ?? r.sprint_id ?? null,
    sprintName: r.sprintName ?? null,
    labels: r.labels ?? [],
    updatedAt: r.updatedAt ?? r.updated_at ?? null,
    customer,
  }
}

/** The bulk API takes at most this many ids. */
export const MAX_BULK = 200

/** Every project's statuses (board order), grouped by project when there is more than one. */
export function statusChoices(projects: TaskProject[], statusName: (s: TaskStatus) => string, projectName: (p: TaskProject) => string) {
  const many = projects.length > 1
  return projects.flatMap(p =>
    [...p.statuses].sort((a, b) => a.position - b.position).map(s => ({ value: s.id, label: statusName(s), ...(many ? { group: projectName(p) } : {}) }))
  )
}

/** Open sprints, grouped by project when there is more than one. */
export function sprintChoices(sprints: Sprint[], projects: TaskProject[], projectName: (p: TaskProject) => string) {
  const many = projects.length > 1
  return sprints
    .filter(s => s.state !== 'closed')
    .map(s => {
      const p = projects.find(x => x.id === s.projectId)
      return { value: s.id, label: s.name, ...(many && p ? { group: projectName(p) } : {}) }
    })
}

/** A status by id across the loaded projects. */
export function findStatus(projects: TaskProject[], id: string | null): TaskStatus | null {
  if (!id) return null
  for (const p of projects) {
    const s = p.statuses.find(x => x.id === id)
    if (s) return s
  }
  return null
}

/** Selection after a click: shift-click adds the range from the last clicked row. */
export function toggleSelection(selected: Set<string>, ids: string[], id: string, anchor: string | null, range: boolean): Set<string> {
  const next = new Set(selected)
  const on = !selected.has(id)
  const a = anchor ? ids.indexOf(anchor) : -1
  const b = ids.indexOf(id)
  const span = range && a >= 0 && b >= 0 ? ids.slice(Math.min(a, b), Math.max(a, b) + 1) : [id]
  for (const x of span) {
    if (on) next.add(x)
    else next.delete(x)
  }
  return next
}
