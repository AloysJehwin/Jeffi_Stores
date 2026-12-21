import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/backlog', () => ({ getBacklog: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/tasks/backlog/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getBacklog } from '@/lib/tasks/backlog'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/backlog'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })

describe('GET tasks/backlog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('relays 401 and 403 under tasks:read', async () => {
    deny(401)
    expect((await GET(req())).status).toBe(401)
    deny(403)
    expect((await GET(req())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:read')
  })

  it('returns the backlog for the project', async () => {
    vi.mocked(getBacklog).mockResolvedValue({ sprints: [], backlog: [] } as any)
    expect(await (await GET(req('GET', undefined, '?project=OPS&q=cart'))).json()).toEqual({ sprints: [], backlog: [] })
    expect(getBacklog).toHaveBeenCalledWith({ project: 'OPS', q: 'cart' })
  })

  it('404s on an unknown project', async () => {
    vi.mocked(getBacklog).mockRejectedValueOnce(new TaskError(404, 'projectNotFound'))
    expect((await GET(req('GET', undefined, '?project=ZZ'))).status).toBe(404)
  })
})
