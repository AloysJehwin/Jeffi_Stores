import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/packing/summary', () => ({ orderPackingSummary: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/packing/orders/[id]/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { orderPackingSummary } from '@/lib/packing/summary'

const admin = { adminId: 'a1', role: 'viewer', scopes: [] } as any
const call = () => GET(new NextRequest('http://localhost/api/admin/packing/orders/o1'), { params: Promise.resolve({ id: 'o1' }) })

describe('GET /api/admin/packing/orders/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(admin)
    vi.mocked(hasScope).mockReturnValue(true)
  })

  it('returns 401 without a session', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await call()).status).toBe(401)
  })

  it('returns 403 without packing:read or orders:read', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await call()).status).toBe(403)
    expect(vi.mocked(hasScope).mock.calls.map(c => c[2])).toEqual(['packing:read', 'orders:read'])
  })

  it('lets an order reader see it without the packing scope', async () => {
    vi.mocked(hasScope).mockImplementation((_r, _s, k) => k === 'orders:read')
    vi.mocked(orderPackingSummary).mockResolvedValue({ sessions: [] })
    expect((await call()).status).toBe(200)
  })

  it('returns the sessions for the order', async () => {
    vi.mocked(orderPackingSummary).mockResolvedValue({ sessions: [{ id: 's1' }] } as any)
    expect((await (await call()).json()).sessions).toHaveLength(1)
    expect(orderPackingSummary).toHaveBeenCalledWith('o1')
  })

  it('maps a failure to 500', async () => {
    vi.mocked(orderPackingSummary).mockRejectedValue(new Error('db'))
    expect((await call()).status).toBe(500)
  })
})
