import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/orders/inventory', () => ({
  countProductsWithoutStockSync: vi.fn(async () => 7),
  enableStockSyncForAllProducts: vi.fn(async () => ({ switched: 7 })),
}))
vi.mock('@/lib/catalog/stock-controls', () => ({
  countRestorableStockSync: vi.fn(async () => 4),
  restoreForcedStockSync: vi.fn(async () => ({ restored: 4 })),
}))
vi.mock('@/lib/orders/placement', () => ({ stockFollowsInventory: vi.fn(async () => false) }))

import { GET, POST, DELETE } from '@admin/app/api/(admin)/admin/settings/stock-sync/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { enableStockSyncForAllProducts } from '@/lib/orders/inventory'
import { restoreForcedStockSync } from '@/lib/catalog/stock-controls'
import { stockFollowsInventory } from '@/lib/orders/placement'

const req = (method = 'GET') => new NextRequest('http://localhost/api/admin/settings/stock-sync', { method })
const as = (scopes: string[]) => vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'admin', scopes } as any)

beforeEach(() => vi.clearAllMocks())

describe('/api/admin/settings/stock-sync', () => {
  it('needs a session', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await GET(req())).status).toBe(401)
    expect((await POST(req('POST'))).status).toBe(401)
    expect((await DELETE(req('DELETE'))).status).toBe(401)
  })

  it('refuses the count to settings:read alone', async () => {
    as(['settings:read'])
    expect((await GET(req())).status).toBe(403)
  })

  it('counts the products without stock sync for settings:write', async () => {
    as(['settings:write'])
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ withoutSync: 7, restorable: 4 })
  })

  it('switches it on for every product only with settings:write', async () => {
    as(['settings:read'])
    expect((await POST(req('POST'))).status).toBe(403)
    expect(enableStockSyncForAllProducts).not.toHaveBeenCalled()
    as(['settings:write'])
    const res = await POST(req('POST'))
    expect(await res.json()).toEqual({ switched: 7 })
    expect(enableStockSyncForAllProducts).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'a1' }))
  })

  it('restores the forced change only with settings:write and stock validation off', async () => {
    as(['settings:read'])
    expect((await DELETE(req('DELETE'))).status).toBe(403)
    as(['settings:write'])
    vi.mocked(stockFollowsInventory).mockResolvedValueOnce(true)
    expect((await DELETE(req('DELETE'))).status).toBe(409)
    expect(restoreForcedStockSync).not.toHaveBeenCalled()
    expect(await (await DELETE(req('DELETE'))).json()).toEqual({ restored: 4 })
  })

  it('refuses a member without settings', async () => {
    as(['orders:read'])
    expect((await GET(req())).status).toBe(403)
  })
})
