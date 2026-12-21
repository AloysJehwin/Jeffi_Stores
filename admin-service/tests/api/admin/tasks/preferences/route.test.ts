import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/preferences', () => ({ getPreferences: vi.fn(), updatePreferences: vi.fn() }))

import { GET, PATCH } from '@admin/app/api/(admin)/admin/tasks/preferences/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getPreferences, updatePreferences } from '@/lib/tasks/preferences'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/preferences'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })

describe('tasks/preferences', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('is self-service under tasks:read', async () => {
    deny(401)
    expect((await GET(req())).status).toBe(401)
    deny(403)
    expect((await PATCH(req('PATCH', { digest: false }))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:read')
    expect(updatePreferences).not.toHaveBeenCalled()
  })

  it('GET returns the caller\'s settings', async () => {
    vi.mocked(getPreferences).mockResolvedValue({ digest: true, digestHour: 9 } as any)
    expect(await (await GET(req())).json()).toEqual({ digest: true, digestHour: 9 })
    expect(getPreferences).toHaveBeenCalledWith(U)
  })

  it('PATCH 400s on a bad hour or gadget', async () => {
    expect((await PATCH(req('PATCH', { digestHour: 24 }))).status).toBe(400)
    expect((await PATCH(req('PATCH', { dashboard: { gadgets: ['weather'] } }))).status).toBe(400)
    expect(updatePreferences).not.toHaveBeenCalled()
  })

  it('PATCH saves the caller\'s settings', async () => {
    vi.mocked(updatePreferences).mockResolvedValue({ digest: false } as any)
    expect(await (await PATCH(req('PATCH', { digest: false, board: { swimlane: 'assignee' } }))).json()).toEqual({ digest: false })
    expect(updatePreferences).toHaveBeenCalledWith(U, { digest: false, board: { swimlane: 'assignee' } })
  })
})
