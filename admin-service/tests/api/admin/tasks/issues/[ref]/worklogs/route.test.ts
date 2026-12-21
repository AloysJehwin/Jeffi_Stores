import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/worklogs', () => ({ listWorklogs: vi.fn(), addWorklog: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/tasks/issues/[ref]/worklogs/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { addWorklog, listWorklogs } from '@/lib/tasks/worklogs'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/issues/OPS-1/worklogs'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ ref: 'OPS-1' }) }

describe('tasks/issues/[ref]/worklogs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('gates read and write', async () => {
    deny(401)
    expect((await GET(req(), ctx)).status).toBe(401)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:read')
    deny(403)
    expect((await POST(req('POST', { minutes: 30 }), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:write')
    expect(addWorklog).not.toHaveBeenCalled()
  })

  it('GET lists the time logged', async () => {
    vi.mocked(listWorklogs).mockResolvedValue([{ id: U2, minutes: 30 }] as any)
    expect(await (await GET(req(), ctx)).json()).toEqual({ worklogs: [{ id: U2, minutes: 30 }] })
  })

  it('POST 400s on zero or fractional minutes', async () => {
    expect((await POST(req('POST', { minutes: 0 }), ctx)).status).toBe(400)
    expect((await POST(req('POST', { minutes: 1.5 }), ctx)).status).toBe(400)
    expect(addWorklog).not.toHaveBeenCalled()
  })

  it('POST logs time', async () => {
    vi.mocked(addWorklog).mockResolvedValue({ id: U2, minutes: 45 } as any)
    const res = await POST(req('POST', { minutes: 45, remainingMinutes: 60, note: 'review' }), ctx)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ worklog: { id: U2, minutes: 45 } })
    expect(addWorklog).toHaveBeenCalledWith(U, 'OPS-1', { minutes: 45, remainingMinutes: 60, note: 'review' })
  })
})
