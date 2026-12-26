import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn() }))
vi.mock('@/lib/auth/auth-sessions', () => ({ endCustomerSessions: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn(async () => {}), completeAutoTask: vi.fn(async () => {}) }))

import { POST } from '@admin/app/api/(admin)/admin/customers/bulk/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { endCustomerSessions } from '@/lib/auth/auth-sessions'
import { query } from '@/lib/shared/db'
import { logActivity } from '@/lib/shared/activity'
import { createAutoTask } from '@/lib/shared/auto-tasks'

const req = (body: unknown) =>
  new NextRequest('http://localhost/api/admin/customers/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
const as = (scopes: string[]) => vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'staff', scopes } as any)

beforeEach(() => {
  vi.clearAllMocks()
  as(['customers:write'])
  vi.mocked(query).mockResolvedValue({ rows: [{ id: 'u1' }, { id: 'u2' }] } as any)
})

describe('/api/admin/customers/bulk', () => {
  it('needs a session with customers:write', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(null)
    expect((await POST(req({ ids: ['u1'], action: 'flag' }))).status).toBe(401)
    as(['customers:read'])
    expect((await POST(req({ ids: ['u1'], action: 'flag' }))).status).toBe(403)
    expect(query).not.toHaveBeenCalled()
  })

  it('refuses an unknown action, no customers, too many, or a tag action without a tag', async () => {
    for (const body of [
      { ids: ['u1'], action: 'erase' },
      { ids: [], action: 'activate' },
      { ids: Array.from({ length: 501 }, (_, i) => `u${i}`), action: 'activate' },
      { ids: ['u1'], action: 'add_tag', tag: '  ' },
    ]) {
      expect((await POST(req(body))).status).toBe(400)
    }
    expect(query).not.toHaveBeenCalled()
  })

  it('flags every customer, with the timeline entry and review task of the single action', async () => {
    const res = await POST(req({ ids: ['u1', 'u2'], action: 'flag', reason: 'Fraud' }))
    expect(await res.json()).toEqual({ success: true, updated: 2 })
    expect(vi.mocked(query).mock.calls[0]![1]).toEqual([['u1', 'u2'], 'Fraud'])
    expect(logActivity).toHaveBeenCalledTimes(2)
    expect(createAutoTask).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u2', sourceKind: 'review_flagged' }))
  })

  it('signs every customer out whom it deactivates or flags, and nobody otherwise', async () => {
    for (const action of ['deactivate', 'flag']) {
      vi.mocked(endCustomerSessions).mockClear()
      await POST(req({ ids: ['u1', 'u2', 'gone'], action }))
      expect(vi.mocked(endCustomerSessions).mock.calls).toEqual([['u1'], ['u2']])
    }
    vi.mocked(endCustomerSessions).mockClear()
    await POST(req({ ids: ['u1', 'u2'], action: 'activate' }))
    await POST(req({ ids: ['u1', 'u2'], action: 'add_tag', tag: 'vip' }))
    expect(endCustomerSessions).not.toHaveBeenCalled()
  })

  it('still notes the change when the sessions could not be ended', async () => {
    vi.mocked(endCustomerSessions).mockRejectedValue(new Error('db'))
    const res = await POST(req({ ids: ['u1', 'u2'], action: 'deactivate' }))
    expect(await res.json()).toEqual({ success: true, updated: 2 })
    expect(logActivity).toHaveBeenCalledTimes(2)
  })

  it('adds a tag lower-cased', async () => {
    await POST(req({ ids: ['u1'], action: 'add_tag', tag: ' VIP ' }))
    expect(vi.mocked(query).mock.calls[0]![1]).toEqual([['u1'], 'vip', 'a1'])
    expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({ kind: 'tag_added', metadata: { tag: 'vip' } }))
  })
})
