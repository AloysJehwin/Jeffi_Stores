import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/worklogs', () => ({ deleteWorklog: vi.fn() }))

import { DELETE } from '@admin/app/api/(admin)/admin/tasks/worklogs/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { deleteWorklog } from '@/lib/tasks/worklogs'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/worklogs/x'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: U2 }) }

describe('DELETE tasks/worklogs/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    deny(401)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(401)
    expect(deleteWorklog).not.toHaveBeenCalled()
  })

  it('404s on a bad id', async () => {
    expect((await DELETE(req('DELETE'), { params: Promise.resolve({ id: 'x' }) })).status).toBe(404)
  })

  it('lets admins remove any entry, others only their own', async () => {
    expect(await (await DELETE(req('DELETE'), ctx)).json()).toEqual({ ok: true })
    expect(deleteWorklog).toHaveBeenCalledWith(U, U2, true)
    vi.mocked(requireAdminScope).mockResolvedValue({ ...admin, role: 'moderator' } as any)
    vi.mocked(deleteWorklog).mockRejectedValueOnce(new TaskError(403, 'worklogNotYours'))
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(403)
    expect(deleteWorklog).toHaveBeenLastCalledWith(U, U2, false)
  })
})
