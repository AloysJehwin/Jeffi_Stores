import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/reminders', () => ({ listReminders: vi.fn(), addReminder: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/tasks/issues/[ref]/reminders/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { addReminder, listReminders } from '@/lib/tasks/reminders'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/issues/OPS-1/reminders'
const req = (method = 'GET', body?: unknown, query = '') =>
  new NextRequest(URL_ + query, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) })
const ctx = { params: Promise.resolve({ ref: 'OPS-1' }) }

describe('tasks/issues/[ref]/reminders', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('is self-service under tasks:read', async () => {
    deny(401)
    expect((await GET(req(), ctx)).status).toBe(401)
    deny(403)
    expect((await POST(req('POST', { remindAt: '2026-12-22T09:00:00+05:30' }), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:read')
    expect(requireAdminScope).not.toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    expect(addReminder).not.toHaveBeenCalled()
  })

  it('GET lists the caller\'s reminders', async () => {
    vi.mocked(listReminders).mockResolvedValue([{ id: U2 }] as any)
    expect(await (await GET(req(), ctx)).json()).toEqual({ reminders: [{ id: U2 }] })
    expect(listReminders).toHaveBeenCalledWith(U, 'OPS-1')
  })

  it('POST 400s without a valid time', async () => {
    expect((await POST(req('POST', { remindAt: 'tomorrow' }), ctx)).status).toBe(400)
    expect((await POST(req('POST', {}), ctx)).status).toBe(400)
    expect(addReminder).not.toHaveBeenCalled()
  })

  it('POST sets a reminder for the caller', async () => {
    vi.mocked(addReminder).mockResolvedValue({ id: U2 } as any)
    const body = { remindAt: '2026-12-22T09:00:00+05:30', note: 'call back' }
    const res = await POST(req('POST', body), ctx)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ reminder: { id: U2 } })
    expect(addReminder).toHaveBeenCalledWith(U, 'OPS-1', body)
  })
})
