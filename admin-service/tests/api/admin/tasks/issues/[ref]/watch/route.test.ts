import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/watchers', () => ({ setWatching: vi.fn() }))

import { DELETE, POST } from '@admin/app/api/(admin)/admin/tasks/issues/[ref]/watch/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { setWatching } from '@/lib/tasks/watchers'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/issues/OPS-1/watch'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ ref: 'OPS-1' }) }

describe('tasks/issues/[ref]/watch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('is self-service under tasks:read', async () => {
    deny(401)
    expect((await POST(req('POST'), ctx)).status).toBe(401)
    deny(403)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:read')
    expect(setWatching).not.toHaveBeenCalled()
  })

  it('watches and unwatches as the caller', async () => {
    vi.mocked(setWatching).mockResolvedValueOnce({ watching: true }).mockResolvedValueOnce({ watching: false })
    expect(await (await POST(req('POST'), ctx)).json()).toEqual({ watching: true })
    expect(setWatching).toHaveBeenCalledWith(U, 'OPS-1', true)
    expect(await (await DELETE(req('DELETE'), ctx)).json()).toEqual({ watching: false })
    expect(setWatching).toHaveBeenLastCalledWith(U, 'OPS-1', false)
  })

  it('404s on an unknown issue', async () => {
    vi.mocked(setWatching).mockRejectedValueOnce(new TaskError(404, 'issueNotFound'))
    expect((await POST(req('POST'), ctx)).status).toBe(404)
  })
})
