import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/sprints', () => ({ listSprints: vi.fn(), createSprint: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/tasks/projects/[id]/sprints/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { createSprint, listSprints } from '@/lib/tasks/sprints'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/projects/OPS/sprints'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: 'OPS' }) }

describe('tasks/projects/[id]/sprints', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('gates read and write', async () => {
    deny(401)
    expect((await GET(req(), ctx)).status).toBe(401)
    deny(403)
    expect((await POST(req('POST', {}), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:read')
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:write')
    expect(createSprint).not.toHaveBeenCalled()
  })

  it('GET lists the sprints', async () => {
    vi.mocked(listSprints).mockResolvedValue([{ id: U, state: 'active' }] as any)
    expect(await (await GET(req(), ctx)).json()).toEqual({ sprints: [{ id: U, state: 'active' }] })
    expect(listSprints).toHaveBeenCalledWith('OPS')
  })

  it('POST 400s on bad dates', async () => {
    expect((await POST(req('POST', { startDate: '21-12-2026' }), ctx)).status).toBe(400)
    expect(createSprint).not.toHaveBeenCalled()
  })

  it('POST creates a sprint', async () => {
    vi.mocked(createSprint).mockResolvedValue({ id: U2, name: 'OPS Sprint 1' } as any)
    const res = await POST(req('POST', { goal: 'Ship' }), ctx)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ sprint: { id: U2, name: 'OPS Sprint 1' } })
    expect(createSprint).toHaveBeenCalledWith(U, 'OPS', { goal: 'Ship' })
  })
})
