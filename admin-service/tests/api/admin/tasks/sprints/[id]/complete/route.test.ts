import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/sprints', () => ({ completeSprint: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/tasks/sprints/[id]/complete/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { completeSprint } from '@/lib/tasks/sprints'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/sprints/x/complete'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: U2 }) }

describe('POST tasks/sprints/[id]/complete', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await POST(req('POST', { moveTo: 'backlog' }), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    deny(401)
    expect((await POST(req('POST', { moveTo: 'backlog' }), ctx)).status).toBe(401)
    expect(completeSprint).not.toHaveBeenCalled()
  })

  it('400s on an unknown target', async () => {
    expect((await POST(req('POST', { moveTo: 'later' }), ctx)).status).toBe(400)
    expect(completeSprint).not.toHaveBeenCalled()
  })

  it('completes the sprint, moving the rest to the backlog by default', async () => {
    vi.mocked(completeSprint).mockResolvedValue({ sprint: { id: U2, state: 'closed' }, moved: 3 } as any)
    expect(await (await POST(req('POST', {}), ctx)).json()).toEqual({ sprint: { id: U2, state: 'closed' }, moved: 3 })
    expect(completeSprint).toHaveBeenCalledWith(U, U2, 'backlog')
    await POST(req('POST', { moveTo: U }), ctx)
    expect(completeSprint).toHaveBeenLastCalledWith(U, U2, U)
  })
})
