import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/projects', () => ({ listProjects: vi.fn(), createProject: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/tasks/projects/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { createProject, listProjects } from '@/lib/tasks/projects'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/projects'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })

describe('tasks/projects', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('relays 401 and 403 and gates read and write', async () => {
    deny(401)
    expect((await GET(req())).status).toBe(401)
    deny(403)
    expect((await POST(req('POST', { key: 'OPS', name: 'Ops' }))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:read')
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    expect(createProject).not.toHaveBeenCalled()
  })

  it('GET lists projects, archived ones with all=1', async () => {
    vi.mocked(listProjects).mockResolvedValue([{ id: U, key: 'OPS' }] as any)
    expect(await (await GET(req())).json()).toEqual({ projects: [{ id: U, key: 'OPS' }] })
    expect(listProjects).toHaveBeenCalledWith({ all: false })
    await GET(req('GET', undefined, '?all=1'))
    expect(listProjects).toHaveBeenLastCalledWith({ all: true })
  })

  it('POST 400s on a bad body', async () => {
    expect((await POST(req('POST', { name: 'Ops' }))).status).toBe(400)
    expect((await POST(req('POST', 'nope'))).status).toBe(400)
    expect(createProject).not.toHaveBeenCalled()
  })

  it('POST creates a project', async () => {
    vi.mocked(createProject).mockResolvedValue({ id: U2, key: 'MKT' } as any)
    const res = await POST(req('POST', { key: 'MKT', name: 'Marketing', leadId: U }))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ project: { id: U2, key: 'MKT' } })
    expect(createProject).toHaveBeenCalledWith(U, { key: 'MKT', name: 'Marketing', leadId: U })
  })

  it('POST answers a taken key with 409', async () => {
    vi.mocked(createProject).mockRejectedValueOnce(new TaskError(409, 'projectKeyTaken', { key: 'MKT' }))
    expect((await POST(req('POST', { key: 'MKT', name: 'Marketing' }))).status).toBe(409)
  })
})
