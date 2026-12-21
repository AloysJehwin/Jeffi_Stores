import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/bulk', () => ({ bulkUpdate: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/tasks/bulk/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { bulkUpdate } from '@/lib/tasks/bulk'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/bulk'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })

describe('POST tasks/bulk', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await POST(req('POST', { ids: [U2], action: 'priority', value: 'high' }))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    deny(401)
    expect((await POST(req('POST', { ids: [U2], action: 'priority', value: 'high' }))).status).toBe(401)
    expect(bulkUpdate).not.toHaveBeenCalled()
  })

  it('400s on a bad body', async () => {
    expect((await POST(req('POST', { ids: [], action: 'priority' }))).status).toBe(400)
    expect((await POST(req('POST', { ids: [U2], action: 'explode' }))).status).toBe(400)
    expect((await POST(req('POST', { ids: ['x'], action: 'delete' }))).status).toBe(400)
    expect(bulkUpdate).not.toHaveBeenCalled()
  })

  it('applies the change', async () => {
    vi.mocked(bulkUpdate).mockResolvedValue({ updated: 2 })
    expect(await (await POST(req('POST', { ids: [U, U2], action: 'labels_add', value: ['ux'] }))).json()).toEqual({ updated: 2 })
    expect(bulkUpdate).toHaveBeenCalledWith(U, [U, U2], 'labels_add', ['ux'])
  })
})
