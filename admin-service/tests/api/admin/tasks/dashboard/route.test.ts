import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/dashboard', () => ({ getDashboard: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/tasks/dashboard/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getDashboard } from '@/lib/tasks/dashboard'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/dashboard'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })

describe('GET tasks/dashboard', () => {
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

  it('returns the gadgets for the caller', async () => {
    vi.mocked(getDashboard).mockResolvedValue({ assigned: [] } as any)
    expect(await (await GET(req('GET', undefined, '?project=OPS&days=14'))).json()).toEqual({ assigned: [] })
    expect(getDashboard).toHaveBeenCalledWith(U, { project: 'OPS', days: 14 })
    await GET(req('GET', undefined, '?days=abc'))
    expect(getDashboard).toHaveBeenLastCalledWith(U, { project: null, days: 30 })
  })
})
