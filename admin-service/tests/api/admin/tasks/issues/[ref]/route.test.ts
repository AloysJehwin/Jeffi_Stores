import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/issues', () => ({ getIssue: vi.fn(), updateIssue: vi.fn(), deleteIssue: vi.fn() }))

import { DELETE, GET, PATCH } from '@admin/app/api/(admin)/admin/tasks/issues/[ref]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { deleteIssue, getIssue, updateIssue } from '@/lib/tasks/issues'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/issues/OPS-1'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ ref: 'OPS-1' }) }
const viewer = { id: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }

describe('tasks/issues/[ref]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('reads with tasks:read, writes with tasks:write', async () => {
    deny(401)
    expect((await GET(req(), ctx)).status).toBe(401)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:read')
    deny(403)
    expect((await PATCH(req('PATCH', { title: 'x' }), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:write')
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:write')
    expect(updateIssue).not.toHaveBeenCalled()
    expect(deleteIssue).not.toHaveBeenCalled()
  })

  it('GET returns the issue for the viewer, 404 when missing', async () => {
    vi.mocked(getIssue).mockResolvedValue({ id: U2, key: 'OPS-1' } as any)
    expect(await (await GET(req(), ctx)).json()).toEqual({ issue: { id: U2, key: 'OPS-1' } })
    expect(getIssue).toHaveBeenCalledWith('OPS-1', viewer)
    vi.mocked(getIssue).mockRejectedValueOnce(new TaskError(404, 'issueNotFound'))
    expect((await GET(req(), ctx)).status).toBe(404)
  })

  it('PATCH 400s on a bad body', async () => {
    expect((await PATCH(req('PATCH', { title: '   ' }), ctx)).status).toBe(400)
    expect((await PATCH(req('PATCH', { priority: 'whenever' }), ctx)).status).toBe(400)
    expect((await PATCH(req('PATCH', { dueDate: '12/21/2026' }), ctx)).status).toBe(400)
    expect(updateIssue).not.toHaveBeenCalled()
  })

  it('PATCH updates, and relays a refused transition as 409', async () => {
    vi.mocked(updateIssue).mockResolvedValue({ id: U2, priority: 'high' } as any)
    expect(await (await PATCH(req('PATCH', { priority: 'high', assigneeId: null }), ctx)).json()).toEqual({ issue: { id: U2, priority: 'high' } })
    expect(updateIssue).toHaveBeenCalledWith(U, 'OPS-1', { priority: 'high', assigneeId: null }, viewer)
    vi.mocked(updateIssue).mockRejectedValueOnce(new TaskError(409, 'transitionNotAllowed', undefined, 'transition'))
    const res = await PATCH(req('PATCH', { statusId: U2 }), ctx)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('transition')
  })

  it('DELETE removes the issue', async () => {
    expect(await (await DELETE(req('DELETE'), ctx)).json()).toEqual({ ok: true })
    expect(deleteIssue).toHaveBeenCalledWith('OPS-1')
  })
})
