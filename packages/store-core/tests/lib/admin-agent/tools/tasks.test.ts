import { describe, it, expect, vi, beforeEach } from 'vitest'

const shared = vi.hoisted(() => ({ callInternalApi: vi.fn() }))
vi.mock('@/lib/admin-agent/actions/shared', () => shared)
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), pool: {} }))
const lib = vi.hoisted(() => ({
  getIssue: vi.fn(),
  getProject: vi.fn(),
  listPeople: vi.fn(),
  listSprints: vi.fn(),
}))
vi.mock('@/lib/tasks/issues', () => ({ getIssue: lib.getIssue }))
vi.mock('@/lib/tasks/projects', () => ({ getProject: lib.getProject, listProjects: vi.fn() }))
vi.mock('@/lib/tasks/lookup', () => ({ listPeople: lib.listPeople }))
vi.mock('@/lib/tasks/sprints', () => ({ listSprints: lib.listSprints }))
vi.mock('@/lib/tasks/comments', () => ({ listComments: vi.fn(async () => []) }))
vi.mock('@/lib/tasks/activity', () => ({ listActivity: vi.fn(async () => []) }))
vi.mock('@/lib/tasks/board', () => ({ getBoard: vi.fn() }))
vi.mock('@/lib/tasks/records', () => ({ issuesForRecord: vi.fn() }))

import { queryMany } from '@/lib/shared/db'
import { TASK_TOOLS, minutesOf } from '@/lib/admin-agent/tools/tasks'
import { TOOL_SCOPES, ACTION_SCOPES } from '@/lib/admin-agent/permissions'
import { createTask, moveTask, taskReminder, bulkUpdateTasks } from '@/lib/admin-agent/actions/tasks'

const actor = { adminId: 'me-id', role: 'staff', scopes: ['tasks:read', 'tasks:write'] }
const tool = (name: string) => TASK_TOOLS.find(t => t.name === name)!
const act = (kind: string, payload: unknown) => ({ id: 'a1', admin_id: 'me-id', conversation_id: 'c1', kind, payload, status: 'approved' }) as any
const project = {
  id: 'p1',
  key: 'OPS',
  name: null,
  isDefault: true,
  statuses: [
    { id: 's1', key: 'todo', name: null, category: 'todo', wipLimit: null },
    { id: 's2', key: 'in_progress', name: null, category: 'in_progress', wipLimit: 3 },
    { id: 's4', key: 'done', name: null, category: 'done', wipLimit: null },
  ],
  transitions: { s1: ['s2'], s2: ['s4'] },
  components: [],
}
const issue = { id: 'i1', key: 'OPS-7', title: 'Call the courier', projectId: 'p1', statusId: 's1', statusCategory: 'todo', children: [] }

beforeEach(() => {
  vi.clearAllMocks()
  lib.getProject.mockResolvedValue(project)
  lib.getIssue.mockResolvedValue(issue)
  lib.listPeople.mockResolvedValue([{ id: 'me-id', name: 'Asha Rao' }, { id: 'a2', name: 'Dev Kumar' }])
  lib.listSprints.mockResolvedValue([{ id: 'sp1', name: 'Sprint 4', state: 'active' }])
})

describe('agent task tools', () => {
  it('gives every task tool a scope: reads and own reminders on tasks:read, changes on tasks:write', () => {
    for (const t of TASK_TOOLS) {
      expect(TOOL_SCOPES[t.name], t.name).toBe(t.mutating && t.name !== 'propose_task_reminder' ? 'tasks:write' : 'tasks:read')
    }
    for (const kind of ['create_task', 'update_task', 'move_task', 'comment_task', 'link_tasks', 'link_task_record', 'log_task_work', 'sprint_action', 'bulk_update_tasks', 'delete_task']) {
      expect(ACTION_SCOPES[kind], kind).toBe('tasks:write')
    }
    expect(ACTION_SCOPES.task_reminder).toBe('tasks:read')
  })

  it('reads durations in 8-hour days', () => {
    expect(minutesOf('1d 2h 30m')).toBe(630)
    expect(minutesOf('45')).toBe(45)
    expect(minutesOf('soon')).toBeNull()
  })

  it('proposes a task in the default project, assigned by name, linked to the order', async () => {
    const r: any = await tool('propose_create_task').handler(
      { title: 'Chase refund', assignee: 'dev', dueDate: '2026-12-24', sprint: 'active', records: [{ kind: 'order', id: 'o1' }, { kind: 'customer', id: 'u1' }] },
      actor
    )
    expect(r).toMatchObject({ proposed: true, kind: 'create_task' })
    expect(r.payload).toMatchObject({ projectId: 'p1', type: 'task', title: 'Chase refund', assigneeId: 'a2', dueDate: '2026-12-24', sprintId: 'sp1', customerId: 'u1', records: [{ kind: 'order', id: 'o1' }] })
  })

  it('names the linked records as people know them, and by no inner id', async () => {
    const order = '65ba385e-0c1d-4f7a-9a51-3f0b6b1e2d44'
    const customer = '0f6c1f9e-6a51-4a0c-8b1e-7a4d2f5b9c10'
    const gone = '7d1b2c3a-1111-4222-8333-944455566677'
    vi.mocked(queryMany).mockImplementation(async (sql: string) =>
      sql.includes('FROM orders') ? [{ id: order, order_number: '1042' }] : sql.includes('FROM users') ? [{ id: customer, first_name: 'Asha', last_name: 'Rao' }] : []
    )
    const linked = (r: any) => r.ui_blocks.at(-1).pairs.find((p: any) => p.key === 'Linked').value
    const records = [{ kind: 'order', id: order }, { kind: 'customer', id: customer }, { kind: 'product', id: gone }]
    const reader = { ...actor, scopes: [...actor.scopes, 'orders:read', 'customers:read', 'products:read'] }
    expect(linked(await tool('propose_create_task').handler({ title: 'Chase refund', records }, reader))).toBe('Order #1042, customer Asha Rao, this product')
    // Without the right to read orders or customers the assistant says no more than the admin may see.
    expect(linked(await tool('propose_create_task').handler({ title: 'Chase refund', records }, actor))).toBe('this order, this customer, this product')

    const r: any = await tool('propose_link_task_record').handler({ ref: 'OPS-7', kind: 'order', id: order }, reader)
    expect(r.confirmation).toBe('Link OPS-7 to Order #1042?')
    expect(r.ui_blocks[0].pairs[1]).toEqual({ key: 'Record', value: 'Order #1042' })
    expect(r.payload).toEqual({ ref: 'OPS-7', kind: 'order', id: order })
  })

  it('refuses a move the workflow forbids, and resolves an allowed one to its status id', async () => {
    await expect(tool('propose_move_task').handler({ ref: 'OPS-7', status: 'done' }, actor)).rejects.toThrow(/doesn't allow/)
    const r: any = await tool('propose_move_task').handler({ ref: 'OPS-7', status: 'in progress' }, actor)
    expect(r.payload).toEqual({ ref: 'OPS-7', statusId: 's2', resolution: null })
  })

  it('turns @names in a comment into mentions', async () => {
    const r: any = await tool('propose_comment_on_task').handler({ ref: 'OPS-7', body: 'Over to you @Dev Kumar' }, actor)
    expect(r.payload).toEqual({ ref: 'OPS-7', body: 'Over to you @[Dev Kumar](a2)', mentions: ['a2'] })
  })
})

describe('approved task actions', () => {
  it('creates through the tracker API', async () => {
    shared.callInternalApi.mockResolvedValueOnce({ ok: true, status: 201, data: { issue: { id: 'i9', key: 'OPS-9' } } })
    const r = await createTask(act('create_task', { title: 'Chase refund', projectId: 'p1' }), 'cookie')
    expect(shared.callInternalApi).toHaveBeenCalledWith('cookie', 'POST', '/api/admin/tasks', { title: 'Chase refund', projectId: 'p1' })
    expect(r.result).toMatchObject({ key: 'OPS-9', href: '/admin/tasks/OPS-9' })
  })

  it('moves, then sets the resolution', async () => {
    shared.callInternalApi.mockResolvedValue({ ok: true, status: 200, data: {} })
    await moveTask(act('move_task', { ref: 'OPS-7', statusId: 's4', resolution: 'wont_do' }), 'cookie')
    expect(shared.callInternalApi).toHaveBeenNthCalledWith(1, 'cookie', 'POST', '/api/admin/tasks/issues/OPS-7/move', { statusId: 's4', force: true })
    expect(shared.callInternalApi).toHaveBeenNthCalledWith(2, 'cookie', 'PATCH', '/api/admin/tasks/issues/OPS-7', { resolution: 'wont_do' })
  })

  it('passes the tracker error back', async () => {
    shared.callInternalApi.mockResolvedValueOnce({ ok: false, status: 409, data: { error: 'Not allowed', code: 'transition' } })
    const r = await moveTask(act('move_task', { ref: 'OPS-7', statusId: 's4' }), 'cookie')
    expect(r).toEqual({ result: null, error: 'Not allowed' })
  })

  it('sets a reminder and watches in one approval', async () => {
    shared.callInternalApi.mockResolvedValue({ ok: true, status: 201, data: {} })
    await taskReminder(act('task_reminder', { ref: 'OPS-7', remindAt: '2026-12-24T09:00:00+05:30', note: null, watch: true }), 'cookie')
    expect(shared.callInternalApi).toHaveBeenCalledWith('cookie', 'POST', '/api/admin/tasks/issues/OPS-7/reminders', { remindAt: '2026-12-24T09:00:00+05:30', note: null })
    expect(shared.callInternalApi).toHaveBeenCalledWith('cookie', 'POST', '/api/admin/tasks/issues/OPS-7/watch')
  })

  it('refuses an unknown bulk action', async () => {
    const r = await bulkUpdateTasks(act('bulk_update_tasks', { ids: ['i1'], action: 'archive' }), 'cookie')
    expect(r.error).toBe('Unsupported bulk action')
    expect(shared.callInternalApi).not.toHaveBeenCalled()
  })
})
