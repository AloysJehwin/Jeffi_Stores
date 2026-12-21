import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/records', () => ({ addRecord: vi.fn(), removeRecord: vi.fn() }))

import { DELETE, POST } from '@admin/app/api/(admin)/admin/tasks/issues/[ref]/records/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { addRecord, removeRecord } from '@/lib/tasks/records'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/issues/OPS-1/records'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ ref: 'OPS-1' }) }
const viewer = { id: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }

describe('tasks/issues/[ref]/records', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('needs tasks:write', async () => {
    deny(403)
    expect((await POST(req('POST', { kind: 'order', id: U2 }), ctx)).status).toBe(403)
    deny(401)
    expect((await DELETE(req('DELETE', undefined, `?kind=order&id=${U2}`), ctx)).status).toBe(401)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    expect(addRecord).not.toHaveBeenCalled()
    expect(removeRecord).not.toHaveBeenCalled()
  })

  it('400s on a bad kind or id', async () => {
    expect((await POST(req('POST', { kind: 'planet', id: U2 }), ctx)).status).toBe(400)
    expect((await DELETE(req('DELETE', undefined, '?kind=order&id=7'), ctx)).status).toBe(400)
    expect(addRecord).not.toHaveBeenCalled()
    expect(removeRecord).not.toHaveBeenCalled()
  })

  it('links and unlinks a record', async () => {
    const res = await POST(req('POST', { kind: 'order', id: U2 }), ctx)
    expect(res.status).toBe(201)
    expect(addRecord).toHaveBeenCalledWith(U, viewer, 'OPS-1', { kind: 'order', id: U2 })
    expect(await (await DELETE(req('DELETE', undefined, `?kind=customer&id=${U2}`), ctx)).json()).toEqual({ ok: true })
    expect(removeRecord).toHaveBeenCalledWith(U, 'OPS-1', { kind: 'customer', id: U2 })
  })

  it('403s on a record the caller cannot read', async () => {
    vi.mocked(addRecord).mockRejectedValueOnce(new TaskError(403, 'recordForbidden'))
    expect((await POST(req('POST', { kind: 'invoice', id: U2 }), ctx)).status).toBe(403)
  })
})
