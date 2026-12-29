import { channelMemberIds, memberRole, requireMember } from './channels'
import { publishScoped } from './events'
import { isRecordKind, requireReadable } from './records'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError, type RecordRef, type TeamTask, type TeamViewer } from './types'

// Tasks one member hands another from a channel: issues in the task tracker (tasks table) that remember the channel.
// Only the record's kind and id are kept, never its data; a customer is the issue's user_id.

const DONE = `t.status IN ('completed', 'cancelled')`

const tasksTable = (s: TeamScope): string => {
  if (!s.tables.tasks) throw new TeamHubError(400, 'Tasks are not available here')
  return s.tables.tasks
}

const selectTasks = (s: TeamScope) => `SELECT t.id, t.channel_id, t.message_id, t.title, t.description, t.assigned_to, t.created_by,
       t.due_at, t.status, t.user_id, t.completed_at, t.created_at, p.key || '-' || t.number AS key,
       (SELECT ${s.users.nameSql} FROM ${s.users.from} WHERE a.id = t.assigned_to) AS assignee_name,
       (SELECT ${s.users.nameSql} FROM ${s.users.from} WHERE a.id = t.created_by) AS created_by_name,
       (SELECT r.kind FROM task_records r WHERE r.task_id = t.id ORDER BY r.created_at LIMIT 1) AS record_kind,
       (SELECT r.record_id FROM task_records r WHERE r.task_id = t.id ORDER BY r.created_at LIMIT 1) AS record_id
  FROM ${tasksTable(s)} t LEFT JOIN task_projects p ON p.id = t.project_id`

export function toTask(r: any): TeamTask {
  const record: RecordRef | null =
    r.record_kind && r.record_id ? { kind: r.record_kind, id: r.record_id } : r.user_id ? { kind: 'customer', id: r.user_id } : null
  return {
    id: r.id,
    key: r.key ?? null,
    channelId: r.channel_id,
    messageId: r.message_id ?? null,
    title: r.title,
    notes: r.description ?? null,
    assigneeId: r.assigned_to,
    assigneeName: r.assignee_name ?? 'Member',
    createdBy: r.created_by ?? null,
    createdByName: r.created_by_name ?? null,
    dueAt: r.due_at ?? null,
    status: r.status === 'completed' || r.status === 'cancelled' ? 'done' : 'open',
    record,
    completedAt: r.completed_at ?? null,
    createdAt: r.created_at,
  }
}

async function loadTask(id: string, s: TeamScope): Promise<TeamTask | null> {
  const r = await s.db.queryOne(`${selectTasks(s)} WHERE t.id = $1 AND t.channel_id IS NOT NULL`, [id])
  return r ? toTask(r) : null
}

async function requireAssignee(channelId: string, assigneeId: string, s: TeamScope) {
  if (!(await memberRole(channelId, assigneeId, s))) throw new TeamHubError(400, 'The assignee must be in this channel')
}

const issueLink = (s: TeamScope, task: TeamTask) => (task.key ? `/admin/tasks/${task.key}` : `${s.pagePath}?tab=chat&channel=${task.channelId}`)

async function logActivity(s: TeamScope, taskId: string, actorId: string, kind: string, field?: string, oldValue?: string | null, newValue?: string | null) {
  await s.db.query(`INSERT INTO task_activity (task_id, actor_id, kind, field, old_value, new_value) VALUES ($1, $2, $3, $4, $5, $6)`, [
    taskId,
    actorId,
    kind,
    field ?? null,
    oldValue ?? null,
    newValue ?? null,
  ])
}

export async function createTask(
  adminId: string,
  input: { channelId: string; messageId?: string | null; title: string; notes?: string | null; assigneeId: string; dueAt?: string | null; record?: RecordRef | null; viewer?: TeamViewer },
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<TeamTask> {
  const table = tasksTable(s)
  await requireMember(input.channelId, adminId, s)
  await requireAssignee(input.channelId, input.assigneeId, s)
  const title = input.title.trim()
  if (!title) throw new TeamHubError(400, 'A task needs a title')
  let record: RecordRef | null = null
  if (input.record) record = (await requireReadable(input.viewer, [input.record], s))[0]
  if (input.messageId) {
    const msg = await s.db.queryOne<{ channel_id: string; records: RecordRef[] | null }>(`SELECT channel_id, records FROM ${s.tables.messages} WHERE id = $1`, [input.messageId])
    if (!msg || msg.channel_id !== input.channelId) throw new TeamHubError(404, 'Message not found')
    const first = msg.records?.[0]
    if (!record && first && isRecordKind(first.kind)) record = { kind: first.kind, id: first.id }
  }
  const customerId = record?.kind === 'customer' ? record.id : null
  const row = await s.db.queryOne<{ id: string }>(
    `INSERT INTO ${table} (channel_id, message_id, title, description, assigned_to, created_by, due_at, user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [input.channelId, input.messageId ?? null, title.slice(0, 200), input.notes?.trim() || null, input.assigneeId, adminId, input.dueAt ?? null, customerId]
  )
  const id = row!.id
  if (record && !customerId) {
    await s.db.query(`INSERT INTO task_records (task_id, kind, record_id, created_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [id, record.kind, record.id, adminId])
  }
  await s.db.query(`INSERT INTO task_watchers (task_id, admin_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`, [id, [...new Set([adminId, input.assigneeId])]])
  await logActivity(s, id, adminId, 'created')
  const task = (await loadTask(id, s))!
  await publishScoped(s, await channelMemberIds(input.channelId, s), { type: 'task', channelId: input.channelId, taskId: task.id, action: 'created' })
  if (s.notify && input.assigneeId !== adminId) {
    await s.notify({ type: 'team_task', title: `${task.createdByName ?? 'A teammate'} assigned you a task`, message: task.title, link: issueLink(s, task), recipientId: input.assigneeId })
  }
  return task
}

/** `channelId`: that channel (members only). `mine`: assigned to the caller. Neither: every task in the caller's channels. */
export async function listTasks(
  adminId: string,
  opts: { channelId?: string | null; mine?: boolean; status?: 'open' | 'done' | 'all' } = {},
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<TeamTask[]> {
  const params: unknown[] = [adminId]
  let where = `t.channel_id IN (SELECT channel_id FROM ${s.tables.members} WHERE admin_id = $1)`
  if (opts.channelId) {
    await requireMember(opts.channelId, adminId, s)
    params.push(opts.channelId)
    where += ` AND t.channel_id = $${params.length}`
  }
  if (opts.mine) where += ` AND t.assigned_to = $1`
  const status = opts.status ?? 'open'
  if (status === 'open') where += ` AND NOT (${DONE})`
  else if (status === 'done') where += ` AND ${DONE}`
  const rows = await s.db.queryMany(`${selectTasks(s)} WHERE ${where} ORDER BY (${DONE}), t.due_at ASC NULLS LAST, t.created_at DESC LIMIT 200`, params)
  return rows.map(toTask)
}

export async function updateTask(
  adminId: string,
  taskId: string,
  patch: { status?: 'open' | 'done'; title?: string; notes?: string | null; dueAt?: string | null; assigneeId?: string },
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<TeamTask> {
  const table = tasksTable(s)
  const cur = await loadTask(taskId, s)
  if (!cur) throw new TeamHubError(404, 'Task not found')
  await requireMember(cur.channelId, adminId, s)
  const sets: string[] = ['updated_at = now()']
  const params: unknown[] = [taskId]
  const changed: [string, string | null, string | null][] = []
  const set = (col: string, v: unknown) => {
    params.push(v)
    sets.push(`${col} = $${params.length}`)
  }
  if (patch.title !== undefined) {
    if (!patch.title.trim()) throw new TeamHubError(400, 'A task needs a title')
    set('title', patch.title.trim().slice(0, 200))
    changed.push(['title', cur.title, patch.title.trim().slice(0, 200)])
  }
  if (patch.notes !== undefined) {
    set('description', patch.notes?.trim() || null)
    changed.push(['description', null, null])
  }
  if (patch.dueAt !== undefined) {
    set('due_at', patch.dueAt)
    changed.push(['due_at', cur.dueAt, patch.dueAt])
  }
  if (patch.assigneeId !== undefined && patch.assigneeId !== cur.assigneeId) {
    await requireAssignee(cur.channelId, patch.assigneeId, s)
    set('assigned_to', patch.assigneeId)
    changed.push(['assignee', cur.assigneeId, patch.assigneeId])
  }
  if (patch.status !== undefined && patch.status !== cur.status) {
    // The trigger moves the workflow status and completed_at with it.
    set('status', patch.status === 'done' ? 'completed' : 'pending')
    set('completed_by', patch.status === 'done' ? adminId : null)
    changed.push(['status', cur.status, patch.status])
  }
  await s.db.query(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = $1`, params)
  for (const [field, oldValue, newValue] of changed) await logActivity(s, taskId, adminId, 'field', field, oldValue, newValue)
  const task = (await loadTask(taskId, s))!
  await publishScoped(s, await channelMemberIds(task.channelId, s), { type: 'task', channelId: task.channelId, taskId, action: 'updated' })
  if (s.notify && task.assigneeId !== cur.assigneeId && task.assigneeId !== adminId) {
    await s.notify({ type: 'team_task', title: 'A task was assigned to you', message: task.title, link: issueLink(s, task), recipientId: task.assigneeId })
  }
  return task
}
