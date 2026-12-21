import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/records', () => ({ issuesForRecord: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/tasks/records/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { issuesForRecord } from '@/lib/tasks/records'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/records'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })

describe('GET tasks/records', () => {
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

  it('400s on a bad kind or id', async () => {
    expect((await GET(req('GET', undefined, `?kind=planet&id=${U2}`))).status).toBe(400)
    expect((await GET(req('GET', undefined, '?kind=order&id=7'))).status).toBe(400)
    expect(issuesForRecord).not.toHaveBeenCalled()
  })

  it('returns the issues linked to the record', async () => {
    vi.mocked(issuesForRecord).mockResolvedValue([{ id: U, key: 'OPS-1' }] as any)
    expect(await (await GET(req('GET', undefined, `?kind=customer&id=${U2}`))).json()).toEqual({ issues: [{ id: U, key: 'OPS-1' }] })
    expect(issuesForRecord).toHaveBeenCalledWith('customer', U2)
  })
})
