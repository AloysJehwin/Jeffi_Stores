import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/orders/profit-queries', () => ({ loadOrderProfit: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn(async (key: string) => key) }))

import { GET } from '@admin/app/api/(admin)/admin/orders/[id]/profit/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { loadOrderProfit } from '@/lib/orders/profit-queries'

const ID = '00000000-0000-4000-b000-000000000001'
const call = (id = ID) => GET(new NextRequest(`http://localhost/api/admin/orders/${id}/profit`), { params: Promise.resolve({ id }) })
const profit = {
  state: 'earned', totals: { sales: 100, cost: 60, profit: 40, margin: 0.4 },
  lines: [{ id: 'l1', cost: 60, suppliers: [{ id: 's1', name: 'Bolt House' }], parts: [{ pieces: 1, unitCost: 60, supplier: { id: 's1', name: 'Bolt House' }, receipt: { number: 'GRN-1' } }] }],
}
const holds = (...scopes: string[]) => vi.mocked(hasScope).mockImplementation((_role, _scopes, scope) => scopes.includes(scope))

describe('GET /api/admin/orders/[id]/profit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as never)
    vi.mocked(loadOrderProfit).mockResolvedValue(profit as never)
    holds('inventory:read', 'products:write')
  })

  it('needs the orders and the money scope, and reads nothing without', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await call()).status).toBe(403)
    expect(vi.mocked(requireAdminScope).mock.calls[0][1]).toEqual(['orders:read', 'financial:read'])
    expect(loadOrderProfit).not.toHaveBeenCalled()
  })

  it('gives the profit with its suppliers', async () => {
    expect(await (await call()).json()).toEqual({ profit, canEditProducts: true })
    expect(loadOrderProfit).toHaveBeenCalledWith(ID)
  })

  it('leaves suppliers and receipts out without inventory:read', async () => {
    holds()
    const body = await (await call()).json()
    expect(JSON.stringify(body)).not.toMatch(/Bolt House|GRN-1/)
    expect(body.canEditProducts).toBe(false)
    expect(body.profit.totals).toEqual(profit.totals)
  })

  it('answers 404 for no such order, and for an id that is none', async () => {
    expect((await call('nope')).status).toBe(404)
    expect(loadOrderProfit).not.toHaveBeenCalled()
    vi.mocked(loadOrderProfit).mockResolvedValue(null)
    expect((await call()).status).toBe(404)
  })
})
