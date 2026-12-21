import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/move', () => ({ moveIssue: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/tasks/issues/[ref]/move/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { moveIssue } from '@/lib/tasks/move'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/issues/OPS-1/move'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ ref: 'OPS-1' }) }

describe('POST tasks/issues/[ref]/move', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await POST(req('POST', { statusId: U2 }), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    deny(401)
    expect((await POST(req('POST', { statusId: U2 }), ctx)).status).toBe(401)
    expect(moveIssue).not.toHaveBeenCalled()
  })

  it('400s on a bad body', async () => {
    expect((await POST(req('POST', { statusId: 'done' }), ctx)).status).toBe(400)
    expect((await POST(req('POST', { force: 'yes' }), ctx)).status).toBe(400)
    expect(moveIssue).not.toHaveBeenCalled()
  })

  it('moves the issue', async () => {
    vi.mocked(moveIssue).mockResolvedValue({ id: U2, statusId: U2 } as any)
    const body = { statusId: U2, sprintId: null, beforeId: U, force: true }
    expect(await (await POST(req('POST', body), ctx)).json()).toEqual({ issue: { id: U2, statusId: U2 } })
    expect(moveIssue).toHaveBeenCalledWith(U, 'OPS-1', body)
  })

  it('409s with the code when the column is full', async () => {
    vi.mocked(moveIssue).mockRejectedValueOnce(new TaskError(409, 'wipFull', { limit: 3 }, 'wip'))
    const res = await POST(req('POST', { statusId: U2 }), ctx)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('wip')
  })
})
