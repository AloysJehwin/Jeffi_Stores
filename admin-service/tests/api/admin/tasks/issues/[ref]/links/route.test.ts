import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/links', () => ({ addLink: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/tasks/issues/[ref]/links/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { addLink } from '@/lib/tasks/links'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/issues/OPS-1/links'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ ref: 'OPS-1' }) }

describe('POST tasks/issues/[ref]/links', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await POST(req('POST', { kind: 'blocks', toRef: 'OPS-2' }), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    deny(401)
    expect((await POST(req('POST', { kind: 'blocks', toRef: 'OPS-2' }), ctx)).status).toBe(401)
    expect(addLink).not.toHaveBeenCalled()
  })

  it('400s on a bad body', async () => {
    expect((await POST(req('POST', { kind: 'causes', toRef: 'OPS-2' }), ctx)).status).toBe(400)
    expect((await POST(req('POST', { kind: 'blocks' }), ctx)).status).toBe(400)
    expect(addLink).not.toHaveBeenCalled()
  })

  it('links the issues', async () => {
    vi.mocked(addLink).mockResolvedValue({ id: U2, kind: 'blocks' } as any)
    const res = await POST(req('POST', { kind: 'blocks', toRef: 'OPS-2', direction: 'inward' }), ctx)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ link: { id: U2, kind: 'blocks' } })
    expect(addLink).toHaveBeenCalledWith(U, 'OPS-1', { kind: 'blocks', toRef: 'OPS-2', direction: 'inward' })
  })

  it('409s on a duplicate link', async () => {
    vi.mocked(addLink).mockRejectedValueOnce(new TaskError(409, 'linkExists'))
    expect((await POST(req('POST', { kind: 'relates', toRef: 'OPS-2' }), ctx)).status).toBe(409)
  })
})
