import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/comments', () => ({ editComment: vi.fn(), deleteComment: vi.fn() }))

import { DELETE, PATCH } from '@admin/app/api/(admin)/admin/tasks/comments/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { deleteComment, editComment } from '@/lib/tasks/comments'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/comments/x'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: U2 }) }

describe('tasks/comments/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await PATCH(req('PATCH', { body: 'x' }), ctx)).status).toBe(403)
    deny(401)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(401)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    expect(editComment).not.toHaveBeenCalled()
    expect(deleteComment).not.toHaveBeenCalled()
  })

  it('400s on an empty body, 404s on a bad id', async () => {
    expect((await PATCH(req('PATCH', { body: '' }), ctx)).status).toBe(400)
    expect((await DELETE(req('DELETE'), { params: Promise.resolve({ id: '42' }) })).status).toBe(404)
    expect(deleteComment).not.toHaveBeenCalled()
  })

  it('edits and deletes as the author', async () => {
    vi.mocked(editComment).mockResolvedValue({ id: U2, body: 'fixed' } as any)
    expect(await (await PATCH(req('PATCH', { body: 'fixed' }), ctx)).json()).toEqual({ comment: { id: U2, body: 'fixed' } })
    expect(editComment).toHaveBeenCalledWith(U, U2, { body: 'fixed' })
    expect(await (await DELETE(req('DELETE'), ctx)).json()).toEqual({ ok: true })
    expect(deleteComment).toHaveBeenCalledWith(U, U2)
  })

  it('403s for someone else\'s comment', async () => {
    vi.mocked(deleteComment).mockRejectedValueOnce(new TaskError(403, 'commentNotAuthor'))
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(403)
  })
})
