import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/reminders', () => ({ deleteReminder: vi.fn() }))

import { DELETE } from '@admin/app/api/(admin)/admin/tasks/reminders/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { deleteReminder } from '@/lib/tasks/reminders'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/reminders/x'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ id: U2 }) }

describe('DELETE tasks/reminders/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('is self-service under tasks:read', async () => {
    deny(401)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(401)
    deny(403)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:read')
    expect(deleteReminder).not.toHaveBeenCalled()
  })

  it('404s on a bad id or someone else\'s reminder', async () => {
    expect((await DELETE(req('DELETE'), { params: Promise.resolve({ id: 'x' }) })).status).toBe(404)
    vi.mocked(deleteReminder).mockRejectedValueOnce(new TaskError(404, 'reminderNotFound'))
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(404)
  })

  it('removes the caller\'s reminder', async () => {
    expect(await (await DELETE(req('DELETE'), ctx)).json()).toEqual({ ok: true })
    expect(deleteReminder).toHaveBeenCalledWith(U, U2)
  })
})
