import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/warehouses/warehouses', () => ({ setDefaultWarehouse: vi.fn() }))
vi.mock('@/lib/warehouses/routing', () => ({ recomputeOpenOrders: vi.fn().mockResolvedValue(0) }))

import { POST } from '@admin/app/api/(admin)/admin/warehouses/[id]/default/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { setDefaultWarehouse } from '@/lib/warehouses/warehouses'
import { admin, denied, params, req } from '../../_helpers'

const gate = vi.mocked(requireAdminScope)

describe('POST /api/admin/warehouses/[id]/default', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 / 403 from the gate', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await POST(req('POST', {}), params())).status).toBe(401)
    gate.mockResolvedValue(denied.forbidden())
    expect((await POST(req('POST', {}), params())).status).toBe(403)
  })
  it('sets the default', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(setDefaultWarehouse).mockResolvedValue({ ok: true, warehouse: { id: 'w' } } as never)
    expect((await POST(req('POST', {}), params())).status).toBe(200)
  })
  it('passes a refusal through', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(setDefaultWarehouse).mockResolvedValue({ ok: false, error: 'inactive', status: 409 })
    expect((await POST(req('POST', {}), params())).status).toBe(409)
  })
  it('500 on a failure', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(setDefaultWarehouse).mockRejectedValue(new Error('x'))
    expect((await POST(req('POST', {}), params())).status).toBe(500)
  })
})
