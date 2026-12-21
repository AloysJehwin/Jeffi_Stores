import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/comments', () => ({ listComments: vi.fn(), addComment: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/tasks/issues/[ref]/comments/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { addComment, listComments } from '@/lib/tasks/comments'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/issues/OPS-1/comments'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ ref: 'OPS-1' }) }

describe('tasks/issues/[ref]/comments', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('gates read and write', async () => {
    deny(401)
    expect((await GET(req(), ctx)).status).toBe(401)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:read')
    deny(403)
    expect((await POST(req('POST', { body: 'hi' }), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:write')
    expect(addComment).not.toHaveBeenCalled()
  })

  it('GET lists the comments', async () => {
    vi.mocked(listComments).mockResolvedValue([{ id: U2, body: 'hi' }] as any)
    expect(await (await GET(req(), ctx)).json()).toEqual({ comments: [{ id: U2, body: 'hi' }] })
    expect(listComments).toHaveBeenCalledWith('OPS-1')
  })

  it('POST 400s on an empty comment or bad mentions', async () => {
    expect((await POST(req('POST', { body: '   ' }), ctx)).status).toBe(400)
    expect((await POST(req('POST', { body: 'hi', mentions: ['bob'] }), ctx)).status).toBe(400)
    expect(addComment).not.toHaveBeenCalled()
  })

  it('POST adds the comment', async () => {
    vi.mocked(addComment).mockResolvedValue({ id: U2, body: 'hi' } as any)
    const res = await POST(req('POST', { body: ' hi ', mentions: [U2] }), ctx)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ comment: { id: U2, body: 'hi' } })
    expect(addComment).toHaveBeenCalledWith(U, 'OPS-1', { body: 'hi', mentions: [U2] })
  })
})
