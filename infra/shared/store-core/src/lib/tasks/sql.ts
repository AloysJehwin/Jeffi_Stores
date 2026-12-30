import { query, withTransaction } from '@/lib/shared/db'
import { TaskError } from './errors'
import { ISSUE_KEY_RE, type Issue, type IssueCard, type Person, type StatusCategory } from './types'

// Database access and the SQL every tasks module shares: names, issue cards, ref lookup.

export interface Db {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }>
}

export const pool: Db = { query: (text, params) => query(text, params as any[]) }

export const tx = <T>(fn: (db: Db) => Promise<T>): Promise<T> =>
  withTransaction(client => fn({ query: (text, params) => client.query(text, params as any[]) }))

export async function rows<T = any>(db: Db, text: string, params?: unknown[]): Promise<T[]> {
  return (await db.query(text, params)).rows as T[]
}

export async function one<T = any>(db: Db, text: string, params?: unknown[]): Promise<T | null> {
  return ((await db.query(text, params)).rows[0] as T) ?? null
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** An admin's display name over a users row aliased `u`. */
export const NAME = (u: string) => `COALESCE(NULLIF(TRIM(${u}.first_name || ' ' || ${u}.last_name), ''), ${u}.email)`
/** Scalar subquery: the name of the admin whose id is in `col`. */
export const ADMIN_NAME = (col: string) => `(SELECT ${NAME('xu')} FROM admins xa JOIN users xu ON xu.id = xa.user_id WHERE xa.id = ${col})`
export const CATEGORY = `COALESCE(s.category, CASE t.status WHEN 'pending' THEN 'todo' WHEN 'in_progress' THEN 'in_progress' ELSE 'done' END)`
export const OPEN = `t.status IN ('pending', 'in_progress')`
export const PRIORITY_ORDER = `CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END`
// The store's zone, read once per query; India's for a store that names none.
export const STORE_TZ = '(SELECT public.store_tz())'
export const STORE_TODAY = `(now() AT TIME ZONE ${STORE_TZ})::date`

const CARD_COLS = `t.id, p.key || '-' || t.number AS key, t.project_id, t.number, t.type, t.title, t.status_id, ${CATEGORY} AS status_category,
  t.priority, t.assigned_to, ${NAME('au')} AS assignee_name, t.parent_id,
  (SELECT pp.key || '-' || par.number FROM tasks par JOIN task_projects pp ON pp.id = par.project_id WHERE par.id = t.parent_id) AS parent_key,
  t.sprint_id, t.rank, t.labels, to_char(t.due_date, 'YYYY-MM-DD') AS due_day, t.story_points::float8 AS points,
  (SELECT count(*)::int FROM tasks c WHERE c.parent_id = t.id) AS sub_total,
  (SELECT count(*)::int FROM tasks c WHERE c.parent_id = t.id AND c.status IN ('completed', 'cancelled')) AS sub_done,
  (SELECT count(*)::int FROM task_comments cm WHERE cm.task_id = t.id AND cm.deleted_at IS NULL) AS comment_count,
  t.user_id, ${NAME('cu')} AS customer_name, t.auto_created, t.source_kind, t.updated_at`

const ISSUE_COLS = `, t.description, t.resolution, t.created_by, ${ADMIN_NAME('t.created_by')} AS reporter_name, t.component_ids,
  to_char(t.start_date, 'YYYY-MM-DD') AS start_day, t.due_at, t.estimate_minutes, t.remaining_minutes, t.spent_minutes,
  t.completed_at, t.created_at, t.status`

/** `t` tasks, `p` its project, `s` its status, `au` the assignee's user row, `cu` the customer. */
export const CARD_FROM = `FROM tasks t
  JOIN task_projects p ON p.id = t.project_id
  LEFT JOIN task_statuses s ON s.id = t.status_id
  LEFT JOIN admins aa ON aa.id = t.assigned_to
  LEFT JOIN users au ON au.id = aa.user_id
  LEFT JOIN users cu ON cu.id = t.user_id`

export const cardsSql = (where: string, order = 't.rank', limit = 500) =>
  `SELECT ${CARD_COLS} ${CARD_FROM} WHERE ${where} ORDER BY ${order} LIMIT ${limit}`

export const issueSql = (where: string) => `SELECT ${CARD_COLS}${ISSUE_COLS} ${CARD_FROM} WHERE ${where}`

export const iso = (v: unknown): string | null => (v == null || v === '' ? null : v instanceof Date ? v.toISOString() : String(v))
export const person = (id: string | null | undefined, name: string | null | undefined): Person | null => (id ? { id, name: name ?? '' } : null)
const num = (v: unknown): number | null => (v == null || v === '' ? null : Number(v))

export function toCard(r: any): IssueCard {
  return {
    id: r.id,
    key: r.key,
    projectId: r.project_id,
    number: Number(r.number),
    type: r.type,
    title: r.title,
    statusId: r.status_id ?? null,
    statusCategory: r.status_category as StatusCategory,
    priority: r.priority,
    assignee: person(r.assigned_to, r.assignee_name),
    parentId: r.parent_id ?? null,
    parentKey: r.parent_key ?? null,
    sprintId: r.sprint_id ?? null,
    rank: Number(r.rank ?? 0),
    labels: r.labels ?? [],
    dueDate: r.due_day ?? null,
    storyPoints: num(r.points),
    subtasks: { total: Number(r.sub_total ?? 0), done: Number(r.sub_done ?? 0) },
    commentCount: Number(r.comment_count ?? 0),
    customer: person(r.user_id, r.customer_name),
    autoCreated: !!r.auto_created,
    sourceKind: r.source_kind ?? null,
    updatedAt: iso(r.updated_at) ?? '',
  }
}

/** The issue row's own fields; the caller adds records, children, links and watchers. */
export function toIssueBase(r: any): Omit<Issue, 'records' | 'children' | 'links' | 'watchers' | 'watching'> {
  return {
    ...toCard(r),
    description: r.description ?? null,
    resolution: r.resolution ?? null,
    reporter: person(r.created_by, r.reporter_name),
    componentIds: r.component_ids ?? [],
    startDate: r.start_day ?? null,
    dueAt: iso(r.due_at),
    estimateMinutes: num(r.estimate_minutes),
    remainingMinutes: num(r.remaining_minutes),
    spentMinutes: Number(r.spent_minutes ?? 0),
    completedAt: iso(r.completed_at),
    createdAt: iso(r.created_at) ?? '',
    status: r.status,
  }
}

/** What most writes need about an issue before changing it. */
export interface IssueHead {
  id: string
  projectId: string
  key: string
  title: string
  statusId: string | null
  sprintId: string | null
  assignedTo: string | null
  createdBy: string | null
}

const HEAD = `SELECT t.id, t.project_id, p.key || '-' || t.number AS key, t.title, t.status_id, t.sprint_id, t.assigned_to, t.created_by
  FROM tasks t JOIN task_projects p ON p.id = t.project_id`

/** An issue by uuid or key (OPS-42); 404 when there is none. */
export async function findIssue(ref: string, db: Db = pool, lock = false): Promise<IssueHead> {
  const value = String(ref ?? '').trim()
  const key = ISSUE_KEY_RE.exec(value.toUpperCase())
  const forUpdate = lock ? ' FOR UPDATE OF t' : ''
  const r = UUID_RE.test(value)
    ? await one(db, `${HEAD} WHERE t.id = $1${forUpdate}`, [value])
    : key
      ? await one(db, `${HEAD} WHERE p.key = $1 AND t.number = $2${forUpdate}`, [key[1], Number(key[2])])
      : null
  if (!r) throw new TaskError(404, 'issueNotFound')
  return { id: r.id, projectId: r.project_id, key: r.key, title: r.title, statusId: r.status_id, sprintId: r.sprint_id, assignedTo: r.assigned_to, createdBy: r.created_by }
}

/** `%term%` for ILIKE, with the wildcard characters escaped. */
export const likeOf = (q: string) => `%${q.trim().replace(/[\\%_]/g, c => `\\${c}`)}%`

/** Title or key match for a search box: an exact key (OPS-42) or a fragment of either. */
export function textMatch(q: string, bind: (v: unknown) => string): string {
  const key = ISSUE_KEY_RE.exec(q.trim().toUpperCase())
  const like = bind(likeOf(q))
  const fragment = `(t.title ILIKE ${like} OR (p.key || '-' || t.number) ILIKE ${like})`
  return key ? `((p.key = ${bind(key[1])} AND t.number = ${bind(Number(key[2]))}) OR ${fragment})` : fragment
}

/** A `$n` binder over a params array. */
export function binder(params: unknown[]) {
  return (v: unknown) => {
    params.push(v)
    return `$${params.length}`
  }
}
