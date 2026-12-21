import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/projects', () => ({ getProject: vi.fn(), saveWorkflow: vi.fn() }))

import { PUT } from '@admin/app/api/(admin)/admin/tasks/projects/[id]/workflow/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getProject, saveWorkflow } from '@/lib/tasks/projects'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/projects/OPS/workflow'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: 'OPS' }) }
const body = {
  statuses: [
    { id: U, category: 'todo' },
    { tempId: 'n1', name: 'QA', category: 'in_progress', wipLimit: 3 },
    { id: U2, category: 'done' },
  ],
  transitions: { [U]: ['n1'] },
}

describe('tasks/projects/[id]/workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
    vi.mocked(getProject).mockResolvedValue({ id: U, key: 'OPS' } as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await PUT(req('PUT', body), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    deny(401)
    expect((await PUT(req('PUT', body), ctx)).status).toBe(401)
    expect(saveWorkflow).not.toHaveBeenCalled()
  })

  it('400s on a bad body', async () => {
    expect((await PUT(req('PUT', { statuses: [{ category: 'todo' }] }), ctx)).status).toBe(400)
    expect((await PUT(req('PUT', { statuses: [{ category: 'nope' }, { category: 'done' }] }), ctx)).status).toBe(400)
    expect(saveWorkflow).not.toHaveBeenCalled()
  })

  it('saves the workflow', async () => {
    vi.mocked(saveWorkflow).mockResolvedValue({ id: U, statuses: [] } as any)
    expect(await (await PUT(req('PUT', body), ctx)).json()).toEqual({ project: { id: U, statuses: [] } })
    expect(saveWorkflow).toHaveBeenCalledWith(U, expect.objectContaining({ transitions: { [U]: ['n1'] } }))
  })

  it('passes on a removed status that needs a target', async () => {
    vi.mocked(saveWorkflow).mockRejectedValueOnce(new TaskError(400, 'workflowMoveRequired'))
    expect((await PUT(req('PUT', body), ctx)).status).toBe(400)
  })
})
