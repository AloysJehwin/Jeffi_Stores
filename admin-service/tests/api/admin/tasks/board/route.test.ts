import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/board', () => ({ getBoard: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/tasks/board/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getBoard } from '@/lib/tasks/board'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/board'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })

describe('GET tasks/board', () => {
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
    expect(getBoard).not.toHaveBeenCalled()
  })

  it('passes the filters through', async () => {
    vi.mocked(getBoard).mockResolvedValue({ columns: [] } as any)
    const res = await GET(req('GET', undefined, '?project=OPS&sprint=none&type=bug,task&mine=1&q=login'))
    expect(await res.json()).toEqual({ columns: [] })
    expect(getBoard).toHaveBeenCalledWith(U, expect.objectContaining({ project: 'OPS', sprint: 'none', type: 'bug,task', q: 'login', mine: true, recent: false }))
  })

  it('400s on a sprint of another project', async () => {
    vi.mocked(getBoard).mockRejectedValueOnce(new TaskError(400, 'sprintInvalid'))
    expect((await GET(req('GET', undefined, '?sprint=' + U2))).status).toBe(400)
  })
})
