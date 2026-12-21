import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/projects', () => ({ getProject: vi.fn(), updateProject: vi.fn() }))

import { GET, PATCH } from '@admin/app/api/(admin)/admin/tasks/projects/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getProject, updateProject } from '@/lib/tasks/projects'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/projects/OPS'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: 'OPS' }) }

describe('tasks/projects/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
    vi.mocked(getProject).mockResolvedValue({ id: U, key: 'OPS' } as any)
  })

  it('relays rejections; PATCH needs tasks:write', async () => {
    deny(401)
    expect((await GET(req(), ctx)).status).toBe(401)
    deny(403)
    expect((await PATCH(req('PATCH', { name: 'x' }), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:write')
    expect(updateProject).not.toHaveBeenCalled()
  })

  it('GET returns the project by key, 404 when missing', async () => {
    expect(await (await GET(req(), ctx)).json()).toEqual({ project: { id: U, key: 'OPS' } })
    expect(getProject).toHaveBeenCalledWith('OPS')
    vi.mocked(getProject).mockRejectedValueOnce(new TaskError(404, 'projectNotFound'))
    expect((await GET(req(), ctx)).status).toBe(404)
  })

  it('PATCH 400s on a bad body', async () => {
    expect((await PATCH(req('PATCH', { isDefault: false }), ctx)).status).toBe(400)
    expect((await PATCH(req('PATCH', { leadId: 'nope' }), ctx)).status).toBe(400)
    expect(updateProject).not.toHaveBeenCalled()
  })

  it('PATCH updates by the resolved id', async () => {
    vi.mocked(updateProject).mockResolvedValue({ id: U, key: 'OPS', name: 'Ops' } as any)
    const res = await PATCH(req('PATCH', { name: 'Ops', archived: false }), ctx)
    expect(await res.json()).toEqual({ project: { id: U, key: 'OPS', name: 'Ops' } })
    expect(updateProject).toHaveBeenCalledWith(U, { name: 'Ops', archived: false })
  })
})
