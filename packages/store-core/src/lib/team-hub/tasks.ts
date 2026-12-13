import { channelMemberIds, memberRole, requireMember } from './channels'
import { publishScoped } from './events'
import { isRecordKind, requireReadable } from './records'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError, type RecordRef, type TeamTask, type TeamViewer } from './types'

// Tasks one member hands another from a channel. Only the record's kind and id are kept, never its data.

const tasksTable = (s: TeamScope): string => {
  if (!s.tables.tasks) throw new TeamHubError(400, 'Tasks are not available here')
  return s.tables.tasks
}

const selectTasks = (s: TeamScope) => `SELECT t.*,
       (SELECT ${s.users.nameSql} FROM ${s.users.from} WHERE a.id = t.assignee_id) AS assignee_name,
       (SELECT ${s.users.nameSql} FROM ${s.users.from} WHERE a.id = t.created_by) AS created_by_name
  FROM ${tasksTable(s)} t`

export function toTask(r: any): TeamTask {
  return {
    id: r.id,
    channelId: r.channel_id,
    messageId: r.message_id ?? null,
    title: r.title,
    notes: r.notes ?? null,
    assigneeId: r.assignee_id,
    assigneeName: r.assignee_name ?? 'Member',
    createdBy: r.created_by ?? null,
    createdByName: r.created_by_name ?? null,
    dueAt: r.due_at ?? null,
    status: r.status,
    record: r.record_kind && r.record_id ? { kind: r.record_kind, id: r.record_id } : null,
    completedAt: r.completed_at ?? null,
    createdAt: r.created_at,
  }
}

async function loadTask(id: string, s: TeamScope): Promise<TeamTask | null> {
  const r = await s.db.queryOne(`${selectTasks(s)} WHERE t.id = $1`, [id])
  return r ? toTask(r) : null
}

async function requireAssignee(channelId: string, assigneeId: string, s: TeamScope) {
  if (!(await memberRole(channelId, assigneeId, s))) throw new TeamHubError(400, 'The assignee must be in this channel')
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
  const row = await s.db.queryOne<{ id: string }>(
    `INSERT INTO ${table} (channel_id, message_id, title, notes, assignee_id, created_by, due_at, record_kind, record_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [input.channelId, input.messageId ?? null, title.slice(0, 200), input.notes?.trim() || null, input.assigneeId, adminId, input.dueAt ?? null, record?.kind ?? null, record?.id ?? null]
  )
  const task = (await loadTask(row!.id, s))!
  await publishScoped(s, await channelMemberIds(input.channelId, s), { type: 'task', channelId: input.channelId, taskId: task.id, action: 'created' })
  if (s.notify && input.assigneeId !== adminId) {
    await s.notify({ type: 'team_task', title: `${task.createdByName ?? 'A teammate'} assigned you a task`, message: task.title, link: `${s.pagePath}?tab=chat&channel=${input.channelId}`, recipientId: input.assigneeId })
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
  if (opts.mine) where += ` AND t.assignee_id = $1`
  const status = opts.status ?? 'open'
  if (status !== 'all') {
    params.push(status)
    where += ` AND t.status = $${params.length}`
  }
  const rows = await s.db.queryMany(`${selectTasks(s)} WHERE ${where} ORDER BY (t.status = 'done'), t.due_at ASC NULLS LAST, t.created_at DESC LIMIT 200`, params)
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
  const set = (col: string, v: unknown) => {
    params.push(v)
    sets.push(`${col} = $${params.length}`)
  }
  if (patch.title !== undefined) {
    if (!patch.title.trim()) throw new TeamHubError(400, 'A task needs a title')
    set('title', patch.title.trim().slice(0, 200))
  }
  if (patch.notes !== undefined) set('notes', patch.notes?.trim() || null)
  if (patch.dueAt !== undefined) set('due_at', patch.dueAt)
  if (patch.assigneeId !== undefined && patch.assigneeId !== cur.assigneeId) {
    await requireAssignee(cur.channelId, patch.assigneeId, s)
    set('assignee_id', patch.assigneeId)
  }
  if (patch.status !== undefined && patch.status !== cur.status) {
    set('status', patch.status)
    if (patch.status === 'done') {
      sets.push('completed_at = now()')
      set('completed_by', adminId)
    } else sets.push('completed_at = NULL', 'completed_by = NULL')
  }
  await s.db.query(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = $1`, params)
  const task = (await loadTask(taskId, s))!
  await publishScoped(s, await channelMemberIds(task.channelId, s), { type: 'task', channelId: task.channelId, taskId, action: 'updated' })
  if (s.notify && task.assigneeId !== cur.assigneeId && task.assigneeId !== adminId) {
    await s.notify({ type: 'team_task', title: 'A task was assigned to you', message: task.title, link: `${s.pagePath}?tab=chat&channel=${task.channelId}`, recipientId: task.assigneeId })
  }
  return task
}
