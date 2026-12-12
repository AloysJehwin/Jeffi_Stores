import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/warehouses/routing', () => ({ recomputeOpenOrders: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/warehouses/routing/recompute/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { recomputeOpenOrders } from '@/lib/warehouses/routing'
import { admin, denied, req } from '../../_helpers'

const gate = vi.mocked(requireAdminScope)

describe('POST /api/admin/warehouses/routing/recompute', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 / 403 from the gate', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await POST(req('POST', {}))).status).toBe(401)
    gate.mockResolvedValue(denied.forbidden())
    expect((await POST(req('POST', {}))).status).toBe(403)
  })
  it('recomputes', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(recomputeOpenOrders).mockResolvedValue(7)
    expect((await (await POST(req('POST', {}))).json()).recomputed).toBe(7)
  })
  it('500 on a failure', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(recomputeOpenOrders).mockRejectedValue(new Error('x'))
    expect((await POST(req('POST', {}))).status).toBe(500)
  })
})
