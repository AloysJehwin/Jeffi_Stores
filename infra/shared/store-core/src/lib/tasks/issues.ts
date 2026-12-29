import type { TeamViewer } from '@/lib/team-hub/types'
import { logActivity, type ActivityInput } from './activity'
import { deleteStoredObjects } from './attachments'
import { TaskError } from './errors'
import { listLinks } from './links'
import { notifyTask } from './notify'
import { assertTransition, defaultProjectId } from './projects'
import { checkRecords, insertRecords, listRecords, type RecordRefKind } from './records'
import { cardsSql, findIssue, issueSql, iso, one, pool, rows, toCard, toIssueBase, tx, type Db } from './sql'
import type { Issue, IssueInput } from './types'
import { addWatchers, listWatchers, watcherIds } from './watchers'

// One issue: read with everything the panel shows, create, edit field by field (each change a history row), delete.

export type IssueCreate = IssueInput & { title: string; records?: { kind: RecordRefKind; id: string }[] }

export async function getIssue(ref: string, viewer: TeamViewer, db: Db = pool): Promise<Issue> {
  const head = await findIssue(ref, db)
  const r = await one(db, issueSql('t.id = $1'), [head.id])
  if (!r) throw new TaskError(404, 'issueNotFound')
  const [children, links, watchers, records] = await Promise.all([
    rows(db, cardsSql('t.parent_id = $1'), [head.id]),
    listLinks(head.id, db),
    listWatchers(head.id, db),
    listRecords(head.id, viewer, db),
  ])
  return { ...toIssueBase(r), records, children: children.map(toCard), links, watchers, watching: watchers.some(w => w.id === viewer.id) }
}

/** Labels trimmed, inner spaces as dashes, de-duplicated. */
export const cleanLabels = (labels: string[]) => [...new Set(labels.map(l => l.trim().replace(/\s+/g, '-')).filter(Boolean))].slice(0, 20)

/** Checks every id the input points at against the issue's project. */
async function checkRefs(db: Db, projectId: string, input: IssueInput, selfId: string | null): Promise<void> {
  const fail = (key: string) => {
    throw new TaskError(400, key)
  }
  if (input.statusId && !(await one(db, `SELECT 1 FROM task_statuses WHERE id = $1 AND project_id = $2`, [input.statusId, projectId]))) fail('statusInvalid')
  if (input.assigneeId && !(await one(db, `SELECT 1 FROM admins WHERE id = $1 AND is_active = true`, [input.assigneeId]))) fail('assigneeInvalid')
  if (input.sprintId && !(await one(db, `SELECT 1 FROM task_sprints WHERE id = $1 AND project_id = $2 AND state <> 'closed'`, [input.sprintId, projectId]))) fail('sprintInvalid')
  if (input.customerId && !(await one(db, `SELECT 1 FROM users WHERE id = $1`, [input.customerId]))) fail('customerInvalid')
  if (input.componentIds?.length) {
    const found = await rows(db, `SELECT id FROM task_components WHERE id = ANY($1::uuid[]) AND project_id = $2`, [input.componentIds, projectId])
    if (found.length !== new Set(input.componentIds).size) fail('componentInvalid')
  }
  if (input.parentId) {
    if (input.parentId === selfId) fail('parentInvalid')
    const parent = await one(db, `SELECT 1 FROM tasks WHERE id = $1 AND project_id = $2`, [input.parentId, projectId])
    if (!parent) fail('parentInvalid')
    if (selfId) {
      // The new parent must not sit under this issue.
      const loop = await one(
        db,
        `WITH RECURSIVE up AS (SELECT id, parent_id, 1 AS depth FROM tasks WHERE id = $1
           UNION ALL SELECT t.id, t.parent_id, up.depth + 1 FROM tasks t JOIN up ON t.id = up.parent_id WHERE up.depth < 50)
         SELECT 1 FROM up WHERE id = $2 LIMIT 1`,
        [input.parentId, selfId]
      )
      if (loop) fail('parentInvalid')
    }
  }
}

export async function createIssue(actorId: string, input: IssueCreate, viewer: TeamViewer): Promise<Issue> {
  if (input.records?.length) await checkRecords(viewer, input.records)
  const made = await tx(async db => {
    const projectId = input.projectId ?? (await defaultProjectId(db))
    const project = await one<{ default_assignee_id: string | null; archived_at: Date | null }>(db, `SELECT default_assignee_id, archived_at FROM task_projects WHERE id = $1`, [projectId])
    if (!project) throw new TaskError(404, 'projectNotFound')
    if (project.archived_at) throw new TaskError(400, 'projectArchived')
    await checkRefs(db, projectId, input, null)
    const assignee = input.assigneeId === undefined ? project.default_assignee_id : input.assigneeId
    const r = await one<{ id: string; key: string }>(
      db,
      `WITH ins AS (
         INSERT INTO tasks (project_id, type, title, description, status_id, priority, assigned_to, created_by, parent_id, sprint_id, labels,
                            component_ids, due_date, due_at, start_date, estimate_minutes, remaining_minutes, story_points, user_id, resolution)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) RETURNING id, project_id, number)
       SELECT ins.id, p.key || '-' || ins.number AS key FROM ins JOIN task_projects p ON p.id = ins.project_id`,
      [
        projectId,
        input.type ?? 'task',
        input.title.trim(),
        input.description?.trim() || null,
        input.statusId ?? null,
        input.priority ?? 'medium',
        assignee ?? null,
        actorId,
        input.parentId ?? null,
        input.sprintId ?? null,
        cleanLabels(input.labels ?? []),
        input.componentIds ?? [],
        input.dueAt ? null : (input.dueDate ?? null),
        input.dueAt ?? null,
        input.startDate ?? null,
        input.estimateMinutes ?? null,
        input.remainingMinutes ?? input.estimateMinutes ?? null,
        input.storyPoints ?? null,
        input.customerId ?? null,
        input.resolution ?? null,
      ]
    )
    await logActivity(db, [{ taskId: r!.id, actorId, kind: 'created' }])
    await addWatchers(db, r!.id, [actorId, assignee])
    if (input.records?.length) await insertRecords(db, r!.id, actorId, input.records)
    return { id: r!.id, key: r!.key, assignee }
  })
  if (made.assignee) await notifyTask('assigned', { id: made.id, key: made.key, title: input.title.trim() }, [made.assignee], { actorId })
  return getIssue(made.id, viewer)
}

// Field -> column and how the stored value reads as text (old/new in the history).
const SIMPLE: [keyof IssueInput, string, string][] = [
  ['title', 'title', 't.title'],
  ['description', 'description', 't.description'],
  ['type', 'type', 't.type'],
  ['priority', 'priority', 't.priority'],
  ['startDate', 'start_date', "to_char(t.start_date, 'YYYY-MM-DD')"],
  ['estimateMinutes', 'estimate_minutes', 't.estimate_minutes::text'],
  ['remainingMinutes', 'remaining_minutes', 't.remaining_minutes::text'],
  ['storyPoints', 'story_points', 't.story_points::float8::text'],
  ['resolution', 'resolution', 't.resolution'],
  ['customerId', 'user_id', 't.user_id::text'],
  ['assigneeId', 'assigned_to', 't.assigned_to::text'],
  ['parentId', 'parent_id', 't.parent_id::text'],
  ['sprintId', 'sprint_id', 't.sprint_id::text'],
]

const asText = (v: unknown): string | null => (v == null ? null : Array.isArray(v) ? v.join(',') : String(v))

/** Applies the given fields; each one that changes writes a history row. Notifies a new assignee and the watchers. */
export async function updateIssue(actorId: string, ref: string, input: IssueInput, viewer: TeamViewer): Promise<Issue> {
  const out = await tx(async db => {
    const head = await findIssue(ref, db, true)
    const cur = await one(
      db,
      `SELECT t.project_id, t.status_id, s.key AS status_key, s.name AS status_name, s.category,
              ${SIMPLE.map(([f, , expr]) => `${expr} AS "${f}"`).join(', ')},
              t.labels, t.component_ids, to_char(t.due_date, 'YYYY-MM-DD') AS due_day, t.due_at,
              (SELECT name FROM task_sprints WHERE id = t.sprint_id) AS sprint_name
         FROM tasks t LEFT JOIN task_statuses s ON s.id = t.status_id WHERE t.id = $1`,
      [head.id]
    )
    const projectId = input.projectId ?? cur.project_id
    const moving = projectId !== cur.project_id
    if (moving) {
      const p = await one(db, `SELECT archived_at FROM task_projects WHERE id = $1`, [projectId])
      if (!p) throw new TaskError(404, 'projectNotFound')
      if (p.archived_at) throw new TaskError(400, 'projectArchived')
    }
    await checkRefs(db, projectId, input, head.id)
    const sets: string[] = []
    const params: unknown[] = [head.id]
    const set = (col: string, v: unknown) => {
      params.push(v)
      sets.push(`${col} = $${params.length}`)
    }
    const history: ActivityInput[] = []
    const change = (field: string, oldValue: unknown, newValue: unknown, meta?: Record<string, unknown>) =>
      history.push({ taskId: head.id, actorId, kind: 'field', field, oldValue: asText(oldValue), newValue: asText(newValue), meta })

    if (moving) {
      set('project_id', projectId)
      change('project', cur.project_id, projectId)
      // Sprints, components and a parent belong to the old project unless the patch names new ones.
      if (input.sprintId === undefined && cur.sprintId) input = { ...input, sprintId: null }
      if (input.componentIds === undefined && cur.component_ids?.length) input = { ...input, componentIds: [] }
      if (input.parentId === undefined && cur.parentId) input = { ...input, parentId: null }
    }
    for (const [field, col] of SIMPLE) {
      let v = input[field]
      if (v === undefined) continue
      if (field === 'title') v = String(v).trim()
      if (field === 'description') v = (v as string | null)?.trim() || null
      if (asText(v) === cur[field]) continue
      set(col, v)
      const meta: Record<string, unknown> = {}
      if (field === 'sprintId') Object.assign(meta, { fromName: cur.sprint_name ?? null, toName: v ? ((await one(db, `SELECT name FROM task_sprints WHERE id = $1`, [v]))?.name ?? null) : null })
      if (field === 'assigneeId' || field === 'parentId' || field === 'customerId') Object.assign(meta, await names(db, field, cur[field], v as string | null))
      change(field === 'assigneeId' ? 'assignee' : field === 'parentId' ? 'parent' : field === 'sprintId' ? 'sprint' : field === 'customerId' ? 'customer' : field, cur[field], v, Object.keys(meta).length ? meta : undefined)
    }
    if (input.labels !== undefined) {
      const next = cleanLabels(input.labels)
      if (asText(next) !== asText(cur.labels ?? [])) {
        set('labels', next)
        change('labels', cur.labels ?? [], next)
      }
    }
    if (input.componentIds !== undefined && asText(input.componentIds) !== asText(cur.component_ids ?? [])) {
      set('component_ids', input.componentIds)
      change('components', cur.component_ids ?? [], input.componentIds)
    }
    if (input.dueAt !== undefined && (input.dueAt ? new Date(input.dueAt).toISOString() : null) !== iso(cur.due_at)) {
      set('due_at', input.dueAt)
      if (!input.dueAt && input.dueDate !== undefined) set('due_date', input.dueDate)
      change('dueAt', iso(cur.due_at), input.dueAt)
    } else if (input.dueAt === undefined && input.dueDate !== undefined && input.dueDate !== cur.due_day) {
      set('due_date', input.dueDate)
      change('dueDate', cur.due_day, input.dueDate)
    }
    let status: { key: string | null; name: string | null } | null = null
    if (input.statusId && input.statusId !== cur.status_id) {
      if (!moving) await assertTransition(db, cur.status_id, input.statusId)
      const next = await one(db, `SELECT key, name, category FROM task_statuses WHERE id = $1`, [input.statusId])
      set('status_id', input.statusId)
      if (next.category === 'done' && cur.category !== 'done') set('completed_by', actorId)
      change('status', cur.status_id, input.statusId, { fromKey: cur.status_key, fromName: cur.status_name, toKey: next.key, toName: next.name })
      status = { key: next.key, name: next.name }
    }
    if (sets.length) await db.query(`UPDATE tasks t SET ${sets.join(', ')} WHERE t.id = $1`, params)
    await logActivity(db, history)
    const assignee = input.assigneeId !== undefined && input.assigneeId !== cur.assigneeId ? input.assigneeId : null
    if (assignee) await addWatchers(db, head.id, [assignee])
    const after = await one<{ key: string; title: string }>(db, `SELECT p.key || '-' || t.number AS key, t.title FROM tasks t JOIN task_projects p ON p.id = t.project_id WHERE t.id = $1`, [head.id])
    return { id: head.id, key: after!.key, title: after!.title, assignee, status }
  })
  const issue = { id: out.id, key: out.key, title: out.title }
  if (out.assignee) await notifyTask('assigned', issue, [out.assignee], { actorId })
  if (out.status) await notifyTask('status', issue, await watcherIds(out.id), { actorId, status: out.status })
  return getIssue(out.id, viewer)
}

async function names(db: Db, field: string, from: string | null, to: string | null): Promise<Record<string, string | null>> {
  const sql =
    field === 'parentId'
      ? `SELECT t.id, p.key || '-' || t.number AS name FROM tasks t JOIN task_projects p ON p.id = t.project_id WHERE t.id = ANY($1::uuid[])`
      : field === 'customerId'
        ? `SELECT u.id, COALESCE(NULLIF(TRIM(u.first_name || ' ' || u.last_name), ''), u.email) AS name FROM users u WHERE u.id = ANY($1::uuid[])`
        : `SELECT a.id, COALESCE(NULLIF(TRIM(u.first_name || ' ' || u.last_name), ''), u.email) AS name FROM admins a JOIN users u ON u.id = a.user_id WHERE a.id = ANY($1::uuid[])`
  const found = await rows<{ id: string; name: string }>(db, sql, [[from, to].filter(Boolean)])
  const of = (id: string | null) => (id ? (found.find(r => r.id === id)?.name ?? null) : null)
  return { fromName: of(from), toName: of(to) }
}

/** Deletes the issue (its comments, history and links go with it; sub-tasks lose their parent) and its files. */
export async function deleteIssue(ref: string): Promise<void> {
  const head = await findIssue(ref)
  const keys = (await rows<{ storage_key: string }>(pool, `SELECT storage_key FROM task_attachments WHERE task_id = $1`, [head.id])).map(r => r.storage_key)
  await pool.query(`DELETE FROM tasks WHERE id = $1`, [head.id])
  await deleteStoredObjects(keys)
}
