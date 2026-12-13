import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/warehouses/pickups', () => ({ eligibleOrders: vi.fn(), listPickups: vi.fn(), requestPickup: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/warehouses/pickups/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { eligibleOrders, listPickups, requestPickup } from '@/lib/warehouses/pickups'
import { admin, ID, ID2, req } from '../_helpers'

const auth = vi.mocked(authenticateAdmin)
const has = vi.mocked(hasScope)
const body = { warehouseId: ID, orderIds: [ID2], pickupDate: '2026-12-20', slot: '14:00', packageCount: 2 }

describe('/api/admin/warehouses/pickups', () => {
  beforeEach(() => vi.clearAllMocks())

  it('GET: 401 and 403, delhivery:read opens it', async () => {
    auth.mockResolvedValue(null)
    expect((await GET(req('GET', undefined, '/pickups'))).status).toBe(401)
    auth.mockResolvedValue(admin)
    has.mockReturnValue(false)
    expect((await GET(req('GET', undefined, '/pickups'))).status).toBe(403)
    has.mockImplementation((_r, _s, scope) => scope === 'delhivery:read')
    vi.mocked(listPickups).mockResolvedValue([])
    expect((await GET(req('GET', undefined, '/pickups'))).status).toBe(200)
  })
  it('GET: 400 on a bad warehouse id, lists pickups and eligible orders', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    expect((await GET(req('GET', undefined, '/pickups?warehouseId=x'))).status).toBe(400)
    vi.mocked(listPickups).mockResolvedValue([{ id: 'p' }] as never)
    vi.mocked(eligibleOrders).mockResolvedValue([{ id: 'o' }] as never)
    const res = await GET(req('GET', undefined, `/pickups?warehouseId=${ID}`))
    expect((await res.json()).orders).toEqual([{ id: 'o' }])
  })
  it('POST: 401 and 403, delhivery:write opens it', async () => {
    auth.mockResolvedValue(null)
    expect((await POST(req('POST', body))).status).toBe(401)
    auth.mockResolvedValue(admin)
    has.mockReturnValue(false)
    expect((await POST(req('POST', body))).status).toBe(403)
    has.mockImplementation((_r, _s, scope) => scope === 'delhivery:write')
    vi.mocked(requestPickup).mockResolvedValue({ ok: true, pickupId: 'P1', orderCount: 1, awbs: ['A'] })
    expect((await POST(req('POST', body))).status).toBe(200)
  })
  it('POST: 400 on a bad date, slot or empty selection', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    expect((await POST(req('POST', { ...body, pickupDate: '20/12/2026' }))).status).toBe(400)
    expect((await POST(req('POST', { ...body, slot: '2pm' }))).status).toBe(400)
    expect((await POST(req('POST', { ...body, orderIds: [] }))).status).toBe(400)
  })
  it('POST: passes the lib refusal and its details through', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    vi.mocked(requestPickup).mockResolvedValue({ ok: false, error: 'Wallet low', status: 402, details: 'x' })
    const res = await POST(req('POST', body))
    expect(res.status).toBe(402)
    expect((await res.json()).details).toBe('x')
  })
})
