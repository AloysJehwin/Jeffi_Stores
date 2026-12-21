import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/lookup', () => ({ listLabels: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/tasks/labels/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listLabels } from '@/lib/tasks/lookup'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/labels'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })

describe('GET tasks/labels', () => {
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

  it('returns the labels matching q', async () => {
    vi.mocked(listLabels).mockResolvedValue(['urgent-fix'])
    expect(await (await GET(req('GET', undefined, '?q=urg'))).json()).toEqual({ labels: ['urgent-fix'] })
    expect(listLabels).toHaveBeenCalledWith('urg')
  })
})
