import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/warehouses/overview', () => ({ getWarehousesOverview: vi.fn() }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: vi.fn(async () => INDIA_REGION) }
})

import { GET } from '@admin/app/api/(admin)/admin/warehouses/overview/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getWarehousesOverview } from '@/lib/warehouses/overview'
import { admin, denied, req } from '../_helpers'

const gate = vi.mocked(requireAdminScope)

describe('GET /api/admin/warehouses/overview', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 / 403 from the gate', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await GET(req('GET', undefined, '/overview'))).status).toBe(401)
    gate.mockResolvedValue(denied.forbidden())
    expect((await GET(req('GET', undefined, '/overview'))).status).toBe(403)
    expect(gate).toHaveBeenCalledWith(expect.anything(), 'warehouses:read')
  })
  it('returns the overview', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(getWarehousesOverview).mockResolvedValue({ kpis: [], attention: [] } as never)
    const res = await GET(req('GET', undefined, '/overview?from=2026-12-01&to=2026-12-07'))
    expect(res.status).toBe(200)
    expect(getWarehousesOverview).toHaveBeenCalledWith({ from: '2026-12-01', to: '2026-12-07' })
  })
  it('500 on a failure', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(getWarehousesOverview).mockRejectedValue(new Error('x'))
    expect((await GET(req('GET', undefined, '/overview'))).status).toBe(500)
  })
})
