import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/returns/withdrawals/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany, queryOne } from '@/lib/shared/db'

const admin = { adminId: 'a1', username: 'staff', role: 'admin', scopes: ['returns:read'] }
const row = {
  id: 'w-1',
  order_id: null,
  order_number: null,
  full_name: 'Asha Rao',
  order_reference: '#1042',
  items: null,
  email: 'asha@example.com',
  received_at: '2026-12-24T09:30:00.000Z',
  handled_at: null,
  handled_by_name: null,
}
const get = (q = '') => GET(new NextRequest(`http://localhost/api/admin/returns/withdrawals${q}`))

describe('GET /api/admin/returns/withdrawals', () => {
  beforeEach(() => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(queryMany).mockReset().mockResolvedValue([row])
    vi.mocked(queryOne).mockReset().mockResolvedValue({ n: 1 })
  })

  it('needs a signed-in admin who may read returns or orders', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(null)
    expect((await get()).status).toBe(401)
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await get()).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('admin', ['returns:read'], 'orders:read')
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('lists the open declarations by default, newest first', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ withdrawals: [row], total: 1, page: 1, hasMore: false })
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toMatch(/WHERE w\.handled_at IS NULL\s+ORDER BY w\.received_at DESC/)
    expect(params).toEqual([50, 0])
    expect(vi.mocked(queryOne).mock.calls[0][0]).toContain('WHERE w.handled_at IS NULL')
  })

  it('lists the handled ones, or all, 50 to a page', async () => {
    vi.mocked(queryOne).mockResolvedValue({ n: 120 })
    const res = await get('?status=handled&page=2')
    expect(await res.json()).toMatchObject({ total: 120, page: 2, hasMore: true })
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toContain('WHERE w.handled_at IS NOT NULL')
    expect(params).toEqual([50, 50])
    await get('?status=all')
    expect(vi.mocked(queryMany).mock.calls[1][0]).not.toContain('WHERE')
  })

  it('refuses a status it does not know', async () => {
    const res = await get('?status=constructor')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid request' })
    expect(queryMany).not.toHaveBeenCalled()
  })
})
