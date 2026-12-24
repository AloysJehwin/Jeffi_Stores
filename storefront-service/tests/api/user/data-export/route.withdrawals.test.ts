import { describe, it, expect, vi, beforeEach } from 'vitest'

// The data download carries the shopper's own withdrawal declarations, read with the profile and keyed on their id.

const { redisMock } = vi.hoisted(() => ({ redisMock: { incr: vi.fn(), ttl: vi.fn(), set: vi.fn() } }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: vi.fn(async () => ({ userId: 'user-7' })) }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn() }))
vi.mock('@/lib/shared/redis', () => ({ default: redisMock }))

import { GET } from '@storefront/app/api/(public)/user/data-export/route'
import * as db from '@/lib/shared/db'

const WITHDRAWALS = [{ full_name: 'Asha', order_reference: '#1042', items: null, email: 'asha@example.com', received_at: '2026-12-24T20:30:00Z' }]

beforeEach(() => {
  vi.clearAllMocks()
  redisMock.incr.mockResolvedValue(1)
  redisMock.ttl.mockResolvedValue(-1)
  redisMock.set.mockResolvedValue('OK')
})

describe('GET /api/user/data-export withdrawals', () => {
  it('lists the shopper’s withdrawals beside the profile, not inside it', async () => {
    vi.mocked(db.queryOne).mockResolvedValue({ email: 'asha@example.com', withdrawals: WITHDRAWALS } as any)
    const body = JSON.parse(await (await GET(new Request('http://localhost/api/user/data-export') as any)).text())
    expect(body.withdrawals).toEqual(WITHDRAWALS)
    expect(body.profile).toEqual({ email: 'asha@example.com' })

    const [sql, params] = vi.mocked(db.queryOne).mock.calls[0] as unknown as [string, unknown[]]
    expect(params).toEqual(['user-7'])
    expect(sql).toMatch(/FROM withdrawal_requests w WHERE w\.user_id = users\.id OR lower\(w\.email\) = lower\(users\.email\)/)
  })

  it('gives an empty list when there are none', async () => {
    vi.mocked(db.queryOne).mockResolvedValue({ email: 'asha@example.com', withdrawals: [] } as any)
    const body = JSON.parse(await (await GET(new Request('http://localhost/api/user/data-export') as any)).text())
    expect(body.withdrawals).toEqual([])
  })
})
