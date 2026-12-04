import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/auth-sessions', () => ({ sweepExpiredAdminSessions: vi.fn() }))
vi.mock('@/lib/admin/draft-locks', () => ({ sweepDraftLocks: vi.fn(async () => ({ presence: 0, released: 0, orphaned: 0, purged: 0 })) }))
vi.mock('@/lib/admin/draft-requests', () => ({ settleDraftRequests: vi.fn(async () => ({ expired: 0, closed: 0 })) }))

import { GET } from '@admin/app/api/(internal)/cron/sweep-sessions/route'
import { sweepExpiredAdminSessions } from '@/lib/auth/auth-sessions'
import { settleDraftRequests } from '@/lib/admin/draft-requests'

const mockSweep = vi.mocked(sweepExpiredAdminSessions)
const req = (auth?: string) =>
  new NextRequest('http://localhost/api/cron/sweep-sessions', { headers: auth ? { authorization: auth } : {} })

beforeEach(() => {
  vi.clearAllMocks()
  process.env.CRON_SECRET = 'secret'
})

describe('GET /api/cron/sweep-sessions', () => {
  it('401 without the cron bearer', async () => {
    expect((await GET(req())).status).toBe(401)
    expect((await GET(req('Bearer nope'))).status).toBe(401)
    expect(mockSweep).not.toHaveBeenCalled()
  })

  it('revokes stale admin sessions and reports the count', async () => {
    mockSweep.mockResolvedValue(['s1', 's2'])
    const res = await GET(req('Bearer secret'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, revoked: 2, drafts: { presence: 0, released: 0, orphaned: 0, purged: 0 }, requests: { expired: 0, closed: 0 } })
    expect(settleDraftRequests).toHaveBeenCalledTimes(1)
  })

  it('reports null requests when the request sweep fails, without failing the run', async () => {
    mockSweep.mockResolvedValue([])
    vi.mocked(settleDraftRequests).mockRejectedValueOnce(new Error('boom'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await GET(req('Bearer secret'))
    expect(res.status).toBe(200)
    expect((await res.json()).requests).toBeNull()
  })

  it('500 when the sweep fails', async () => {
    mockSweep.mockRejectedValue(new Error('db down'))
    const res = await GET(req('Bearer secret'))
    expect(res.status).toBe(500)
  })
})
