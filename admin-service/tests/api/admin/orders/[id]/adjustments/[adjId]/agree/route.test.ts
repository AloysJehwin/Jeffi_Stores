import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn() }))
vi.mock('@/lib/orders/adjustment-decision', () => ({ agreeForCustomer: vi.fn() }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/orders/[id]/adjustments/[adjId]/agree/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { agreeForCustomer } from '@/lib/orders/adjustment-decision'
import { logAdminAudit } from '@/lib/shared/admin-audit'

const admin = { adminId: 'a1', username: 'admin', role: 'admin', scopes: [] }
const call = () =>
  POST(new NextRequest('http://localhost/x', { method: 'POST' }), {
    params: Promise.resolve({ id: 'o1', adjId: 'adj1' }),
  })

describe('POST /api/admin/orders/[id]/adjustments/[adjId]/agree', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(admin)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(queryOne).mockResolvedValue({ order_number: 'ORD-7' })
  })

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await call()).status).toBe(401)
  })

  it('returns 403 without orders:write', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await call()).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('admin', [], 'orders:write')
    expect(agreeForCustomer).not.toHaveBeenCalled()
  })

  it("applies the change for the customer and the order's history names the admin who recorded it", async () => {
    vi.mocked(agreeForCustomer).mockResolvedValue({ ok: true, settlement: 'none' })
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, settlement: 'none' })
    expect(agreeForCustomer).toHaveBeenCalledWith('adj1', 'o1', 'a1')
    expect(logAdminAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        adminId: 'a1',
        action: 'approve',
        entityType: 'order',
        entityId: 'o1',
        summary: 'The customer agreed to the changes to order ORD-7',
        i18n: { key: 'orderChangeAgreed', params: { number: 'ORD-7' } },
      })
    )
  })

  it('passes a refusal on and records nothing', async () => {
    vi.mocked(agreeForCustomer).mockResolvedValue({ ok: false, status: 409, error: 'The customer pays the difference online, so they confirm this change themselves on their order page.' })
    const res = await call()
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/pays the difference online/)
    expect(logAdminAudit).not.toHaveBeenCalled()
  })
})
