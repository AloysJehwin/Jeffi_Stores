import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/activity', () => ({ listActivity: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/tasks/issues/[ref]/activity/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listActivity } from '@/lib/tasks/activity'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/issues/OPS-1/activity'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ ref: 'OPS-1' }) }

describe('GET tasks/issues/[ref]/activity', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('relays 401 and 403 under tasks:read', async () => {
    deny(401)
    expect((await GET(req(), ctx)).status).toBe(401)
    deny(403)
    expect((await GET(req(), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:read')
  })

  it('returns the history', async () => {
    vi.mocked(listActivity).mockResolvedValue([{ id: U2, kind: 'created' }] as any)
    expect(await (await GET(req(), ctx)).json()).toEqual({ activity: [{ id: U2, kind: 'created' }] })
    expect(listActivity).toHaveBeenCalledWith('OPS-1')
  })
})
