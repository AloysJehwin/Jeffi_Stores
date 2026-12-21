import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/projects', () => ({ createComponent: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/tasks/projects/[id]/components/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { createComponent } from '@/lib/tasks/projects'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/projects/OPS/components'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: 'OPS' }) }

describe('tasks/projects/[id]/components', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await POST(req('POST', { name: 'Web' }), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    deny(401)
    expect((await POST(req('POST', { name: 'Web' }), ctx)).status).toBe(401)
  })

  it('400s without a name', async () => {
    expect((await POST(req('POST', { name: '  ' }), ctx)).status).toBe(400)
    expect(createComponent).not.toHaveBeenCalled()
  })

  it('creates a component', async () => {
    vi.mocked(createComponent).mockResolvedValue({ id: U2, name: 'Web' } as any)
    const res = await POST(req('POST', { name: 'Web', leadId: U }), ctx)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ component: { id: U2, name: 'Web' } })
    expect(createComponent).toHaveBeenCalledWith('OPS', { name: 'Web', leadId: U })
  })
})
