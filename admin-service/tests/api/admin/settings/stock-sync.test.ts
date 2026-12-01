import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/orders/inventory', () => ({
  countProductsWithoutStockSync: vi.fn(async () => 7),
  enableStockSyncForAllProducts: vi.fn(async () => ({ updated: 7 })),
}))

import { GET, POST } from '@admin/app/api/(admin)/admin/settings/stock-sync/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { enableStockSyncForAllProducts } from '@/lib/orders/inventory'

const req = (method = 'GET') => new NextRequest('http://localhost/api/admin/settings/stock-sync', { method })
const as = (scopes: string[]) => vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'admin', scopes } as any)

beforeEach(() => vi.clearAllMocks())

describe('/api/admin/settings/stock-sync', () => {
  it('needs a session', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await GET(req())).status).toBe(401)
    expect((await POST(req('POST'))).status).toBe(401)
  })

  it('counts the products without stock sync for settings:read', async () => {
    as(['settings:read'])
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ withoutSync: 7 })
  })

  it('switches it on for every product only with settings:write', async () => {
    as(['settings:read'])
    expect((await POST(req('POST'))).status).toBe(403)
    expect(enableStockSyncForAllProducts).not.toHaveBeenCalled()
    as(['settings:write'])
    const res = await POST(req('POST'))
    expect(await res.json()).toEqual({ updated: 7 })
  })

  it('refuses a member without settings', async () => {
    as(['orders:read'])
    expect((await GET(req())).status).toBe(403)
  })
})
