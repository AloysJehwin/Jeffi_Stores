import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/sprints', () => ({ startSprint: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/tasks/sprints/[id]/start/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { startSprint } from '@/lib/tasks/sprints'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/sprints/x/start'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: U2 }) }
const body = { startDate: '2026-12-21', endDate: '2027-01-03', goal: 'Checkout' }

describe('POST tasks/sprints/[id]/start', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await POST(req('POST', body), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    deny(401)
    expect((await POST(req('POST', body), ctx)).status).toBe(401)
    expect(startSprint).not.toHaveBeenCalled()
  })

  it('400s without dates or with the end first', async () => {
    expect((await POST(req('POST', { startDate: '2026-12-21' }), ctx)).status).toBe(400)
    expect((await POST(req('POST', { startDate: '2026-12-21', endDate: '2026-12-01' }), ctx)).status).toBe(400)
    expect(startSprint).not.toHaveBeenCalled()
  })

  it('starts the sprint', async () => {
    vi.mocked(startSprint).mockResolvedValue({ id: U2, state: 'active' } as any)
    expect(await (await POST(req('POST', body), ctx)).json()).toEqual({ sprint: { id: U2, state: 'active' } })
    expect(startSprint).toHaveBeenCalledWith(U2, body)
  })

  it('409s when another sprint is active', async () => {
    vi.mocked(startSprint).mockRejectedValueOnce(new TaskError(409, 'sprintActiveExists'))
    expect((await POST(req('POST', body), ctx)).status).toBe(409)
  })
})
