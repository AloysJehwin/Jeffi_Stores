import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/attachments', () => ({ attachmentLink: vi.fn(), deleteAttachment: vi.fn() }))

import { DELETE, GET } from '@admin/app/api/(admin)/admin/tasks/attachments/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { attachmentLink, deleteAttachment } from '@/lib/tasks/attachments'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/attachments/x'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: U2 }) }

describe('tasks/attachments/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('downloads need tasks:read, deletes tasks:write', async () => {
    deny(401)
    expect((await GET(req(), ctx)).status).toBe(401)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:read')
    deny(403)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:write')
    expect(attachmentLink).not.toHaveBeenCalled()
    expect(deleteAttachment).not.toHaveBeenCalled()
  })

  it('GET redirects to the signed link', async () => {
    vi.mocked(attachmentLink).mockResolvedValue('https://bucket.example/tasks/a.pdf?sig=1')
    const res = await GET(req(), ctx)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://bucket.example/tasks/a.pdf?sig=1')
    expect(attachmentLink).toHaveBeenCalledWith(U2)
  })

  it('404s on a bad or unknown id', async () => {
    expect((await GET(req(), { params: Promise.resolve({ id: 'a.pdf' }) })).status).toBe(404)
    vi.mocked(attachmentLink).mockRejectedValueOnce(new TaskError(404, 'attachmentNotFound'))
    expect((await GET(req(), ctx)).status).toBe(404)
  })

  it('DELETE removes the file', async () => {
    expect(await (await DELETE(req('DELETE'), ctx)).json()).toEqual({ ok: true })
    expect(deleteAttachment).toHaveBeenCalledWith(U, U2)
  })
})
