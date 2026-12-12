import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/warehouses/provider-sync', () => ({ syncWarehouseToProviders: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/warehouses/[id]/sync/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { syncWarehouseToProviders } from '@/lib/warehouses/provider-sync'
import { admin, denied, params, req } from '../../_helpers'

const gate = vi.mocked(requireAdminScope)

describe('POST /api/admin/warehouses/[id]/sync', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 / 403 from the gate', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await POST(req('POST', {}), params())).status).toBe(401)
    gate.mockResolvedValue(denied.forbidden())
    expect((await POST(req('POST', {}), params())).status).toBe(403)
    expect(gate).toHaveBeenCalledWith(expect.anything(), 'warehouses:write')
  })
  it('400 on an unknown provider', async () => {
    gate.mockResolvedValue(admin)
    expect((await POST(req('POST', { provider: 'fedex' }), params())).status).toBe(400)
  })
  it('syncs every provider, or the named one', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(syncWarehouseToProviders).mockResolvedValue([])
    expect((await POST(req('POST', {}), params())).status).toBe(200)
    expect(syncWarehouseToProviders).toHaveBeenLastCalledWith(expect.any(String), {})
    await POST(req('POST', { provider: 'delhivery' }), params())
    expect(syncWarehouseToProviders).toHaveBeenLastCalledWith(expect.any(String), { providers: ['delhivery'] })
  })
  it('500 when the sync throws', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(syncWarehouseToProviders).mockRejectedValue(new Error('x'))
    expect((await POST(req('POST', {}), params())).status).toBe(500)
  })
})
