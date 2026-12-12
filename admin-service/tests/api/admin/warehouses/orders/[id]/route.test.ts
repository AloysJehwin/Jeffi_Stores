import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/warehouses/routing', () => ({ assignWarehouse: vi.fn(), assignSuggested: vi.fn() }))
vi.mock('@/lib/warehouses/order-routing', () => ({ getOrderRouting: vi.fn() }))
vi.mock('@/lib/warehouses/routing-settings', () => ({ loadRoutingSettings: vi.fn().mockResolvedValue({ allowSplit: true }) }))

import { GET, PATCH } from '@admin/app/api/(admin)/admin/warehouses/orders/[id]/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { assignWarehouse, assignSuggested } from '@/lib/warehouses/routing'
import { getOrderRouting } from '@/lib/warehouses/order-routing'
import { admin, ID, ID2, params, req } from '../../_helpers'

const auth = vi.mocked(authenticateAdmin)
const has = vi.mocked(hasScope)

describe('/api/admin/warehouses/orders/[id]', () => {
  beforeEach(() => vi.clearAllMocks())

  it('GET: 401 and 403', async () => {
    auth.mockResolvedValue(null)
    expect((await GET(req('GET'), params())).status).toBe(401)
    auth.mockResolvedValue(admin)
    has.mockReturnValue(false)
    expect((await GET(req('GET'), params())).status).toBe(403)
  })
  it('GET: 404 for an unknown order', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    vi.mocked(getOrderRouting).mockResolvedValue(null)
    expect((await GET(req('GET'), params())).status).toBe(404)
  })
  it('GET: routing with canWrite from the scope', async () => {
    auth.mockResolvedValue(admin)
    has.mockImplementation((_r, _s, scope) => scope === 'warehouses:read')
    vi.mocked(getOrderRouting).mockResolvedValue({ orderId: 'o', items: [] } as never)
    const body = await (await GET(req('GET'), params())).json()
    expect(body.canWrite).toBe(false)
    expect(body.allowSplit).toBe(true)
    has.mockReturnValue(true)
    expect((await (await GET(req('GET'), params())).json()).canWrite).toBe(true)
  })
  it('PATCH: 401 / 403', async () => {
    auth.mockResolvedValue(null)
    expect((await PATCH(req('PATCH', { suggested: true }), params())).status).toBe(401)
    auth.mockResolvedValue(admin)
    has.mockReturnValue(false)
    expect((await PATCH(req('PATCH', { suggested: true }), params())).status).toBe(403)
    expect(has).toHaveBeenCalledWith('super_admin', [], 'warehouses:write')
  })
  it('PATCH: 400 with neither or both', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    expect((await PATCH(req('PATCH', {}), params())).status).toBe(400)
    expect((await PATCH(req('PATCH', { warehouseId: ID2, suggested: true }), params())).status).toBe(400)
  })
  it('PATCH: reassigns, or 409 when nothing changed', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    vi.mocked(getOrderRouting).mockResolvedValue({ orderId: 'o' } as never)
    vi.mocked(assignWarehouse).mockResolvedValueOnce({ assigned: 1, skipped: 0 })
    expect((await PATCH(req('PATCH', { warehouseId: ID2 }), params(ID))).status).toBe(200)
    vi.mocked(assignSuggested).mockResolvedValueOnce({ assigned: 0, skipped: 1 })
    expect((await PATCH(req('PATCH', { suggested: true }), params(ID))).status).toBe(409)
  })
})
