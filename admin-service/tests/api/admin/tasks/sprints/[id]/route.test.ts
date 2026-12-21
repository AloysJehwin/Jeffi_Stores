import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/sprints', () => ({ updateSprint: vi.fn(), deleteSprint: vi.fn() }))

import { DELETE, PATCH } from '@admin/app/api/(admin)/admin/tasks/sprints/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { deleteSprint, updateSprint } from '@/lib/tasks/sprints'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/sprints/x'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: U2 }) }

describe('tasks/sprints/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await PATCH(req('PATCH', { name: 'x' }), ctx)).status).toBe(403)
    deny(401)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(401)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    expect(updateSprint).not.toHaveBeenCalled()
    expect(deleteSprint).not.toHaveBeenCalled()
  })

  it('400s on a bad date', async () => {
    expect((await PATCH(req('PATCH', { endDate: 'soon' }), ctx)).status).toBe(400)
    expect(updateSprint).not.toHaveBeenCalled()
  })

  it('updates and deletes', async () => {
    vi.mocked(updateSprint).mockResolvedValue({ id: U2, name: 'Sprint 2' } as any)
    expect(await (await PATCH(req('PATCH', { name: 'Sprint 2', goal: null }), ctx)).json()).toEqual({ sprint: { id: U2, name: 'Sprint 2' } })
    expect(updateSprint).toHaveBeenCalledWith(U2, { name: 'Sprint 2', goal: null })
    expect(await (await DELETE(req('DELETE'), ctx)).json()).toEqual({ ok: true })
    expect(deleteSprint).toHaveBeenCalledWith(U2)
  })

  it('refuses to delete a closed sprint', async () => {
    vi.mocked(deleteSprint).mockRejectedValueOnce(new TaskError(400, 'sprintClosed'))
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(400)
  })
})
