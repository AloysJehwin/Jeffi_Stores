import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/projects', () => ({ updateComponent: vi.fn(), deleteComponent: vi.fn() }))

import { DELETE, PATCH } from '@admin/app/api/(admin)/admin/tasks/components/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { deleteComponent, updateComponent } from '@/lib/tasks/projects'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/components/x'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: U2 }) }

describe('tasks/components/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await PATCH(req('PATCH', { name: 'x' }), ctx)).status).toBe(403)
    deny(401)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(401)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    expect(updateComponent).not.toHaveBeenCalled()
    expect(deleteComponent).not.toHaveBeenCalled()
  })

  it('400s on a bad body, 404s on a bad id', async () => {
    expect((await PATCH(req('PATCH', { leadId: 'nope' }), ctx)).status).toBe(400)
    expect((await DELETE(req('DELETE'), { params: Promise.resolve({ id: 'nope' }) })).status).toBe(404)
    expect(deleteComponent).not.toHaveBeenCalled()
  })

  it('updates and deletes', async () => {
    vi.mocked(updateComponent).mockResolvedValue({ id: U2, name: 'Web' } as any)
    expect(await (await PATCH(req('PATCH', { name: 'Web' }), ctx)).json()).toEqual({ component: { id: U2, name: 'Web' } })
    expect(updateComponent).toHaveBeenCalledWith(U2, { name: 'Web' })
    expect(await (await DELETE(req('DELETE'), ctx)).json()).toEqual({ ok: true })
    expect(deleteComponent).toHaveBeenCalledWith(U2)
  })
})
