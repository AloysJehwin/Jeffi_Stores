import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/records', () => ({ RECORD_KINDS: ['order', 'product', 'customer'], searchRecords: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/tasks/records/search/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { searchRecords } from '@/lib/team-hub/records'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/records/search'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })

describe('GET tasks/records/search', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('relays 401 and 403 under tasks:read', async () => {
    deny(401)
    expect((await GET(req('GET', undefined, '?q=ord'))).status).toBe(401)
    deny(403)
    expect((await GET(req('GET', undefined, '?q=ord'))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:read')
    expect(searchRecords).not.toHaveBeenCalled()
  })

  it('400s without q or with an unknown kind', async () => {
    expect((await GET(req('GET', undefined, '?q=%20%20'))).status).toBe(400)
    expect((await GET(req('GET', undefined, '?q=x&kind=planet'))).status).toBe(400)
    expect((await GET(req('GET', undefined, `?q=${'x'.repeat(101)}`))).status).toBe(400)
    expect(searchRecords).not.toHaveBeenCalled()
  })

  it('searches as the caller', async () => {
    vi.mocked(searchRecords).mockResolvedValue([{ kind: 'order', id: U2, title: '#1001', subtitle: null }])
    const res = await GET(req('GET', undefined, '?q=%201001%20&kind=order'))
    expect(await res.json()).toEqual({ hits: [{ kind: 'order', id: U2, title: '#1001', subtitle: null }] })
    expect(searchRecords).toHaveBeenCalledWith({ id: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }, '1001', 'order')
  })
})
