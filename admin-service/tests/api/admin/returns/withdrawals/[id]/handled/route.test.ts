import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/auto-tasks', () => ({ completeAutoTask: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/returns/withdrawals/[id]/handled/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { completeAutoTask } from '@/lib/shared/auto-tasks'

const ID = '7f1c2d3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f'
const admin = { adminId: 'a1', username: 'staff', role: 'admin', scopes: ['returns:write'] }
const post = (id = ID) =>
  POST(new NextRequest(`http://localhost/api/admin/returns/withdrawals/${id}/handled`, { method: 'POST' }), { params: Promise.resolve({ id }) })

describe('POST /api/admin/returns/withdrawals/[id]/handled', () => {
  beforeEach(() => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(queryOne).mockReset().mockResolvedValue(null)
  })

  it('needs an admin who may change returns', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(null)
    expect((await post()).status).toBe(401)
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await post()).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('admin', ['returns:write'], 'returns:write')
    expect(queryOne).not.toHaveBeenCalled()
  })

  it('records who handled it and when, and closes its task', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: ID, handled_at: '2026-12-24T10:00:00.000Z' })
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ withdrawal: { id: ID, handled_at: '2026-12-24T10:00:00.000Z' } })
    const [sql, params] = vi.mocked(queryOne).mock.calls[0]
    expect(sql).toMatch(/SET handled_at = now\(\), handled_by = \$2\s+WHERE id = \$1 AND handled_at IS NULL/)
    expect(params).toEqual([ID, 'a1'])
    expect(completeAutoTask).toHaveBeenCalledWith('review_withdrawal', ID, { actorAdminId: 'a1' })
  })

  it('keeps the first handling when it was handled already', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: ID, handled_at: '2026-12-23T08:00:00.000Z' })
    const res = await post()
    expect(res.status).toBe(200)
    expect((await res.json()).withdrawal.handled_at).toBe('2026-12-23T08:00:00.000Z')
    expect(completeAutoTask).not.toHaveBeenCalled()
  })

  it('answers 404 for one that does not exist', async () => {
    const res = await post()
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Withdrawal not found' })
    vi.mocked(queryOne).mockClear()
    expect((await post('not-an-id')).status).toBe(404)
    expect(queryOne).not.toHaveBeenCalled()
  })
})
