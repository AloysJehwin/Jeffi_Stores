import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const store = vi.hoisted(() => ({ isIndia: true, sold: false }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => ({ isIndia: store.isIndia }) }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: async () => ({ allowed: store.sold, plan: 'basic', upgradeRequired: 'pro' }) }))
vi.mock('@/lib/payments/bank-transfer/handlers', () => ({ handleBankProofList: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/payments/bank-transfer/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { handleBankProofList } from '@/lib/payments/bank-transfer/handlers'

const req = (query = 'status=pending') => new NextRequest(`http://localhost/api/admin/payments/bank-transfer?${query}`)

/** A member who holds these scopes and no other. */
const holding = (...scopes: string[]) =>
  vi.mocked(requireAdminScope).mockImplementation(async (_req, scope) =>
    [scope].flat().some(s => !!s && scopes.includes(s)) ? ({ adminId: 'a1' } as never) : NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  )

describe('GET /api/admin/payments/bank-transfer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.assign(store, { isIndia: true, sold: false })
  })

  it('returns the auth failure without listing', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await GET(req())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:read')
    expect(handleBankProofList).not.toHaveBeenCalled()
  })

  it('delegates the list to the handler', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as never)
    vi.mocked(handleBankProofList).mockResolvedValue(NextResponse.json({ items: [], total: 0 }))
    expect(await (await GET(req())).json()).toEqual({ items: [], total: 0 })
  })

  it('shows order staff one order’s payment in a store abroad whose plan has no financial scopes', async () => {
    holding('orders:read')
    vi.mocked(handleBankProofList).mockResolvedValue(NextResponse.json({ items: [], total: 0 }))
    store.isIndia = false
    expect((await GET(req('orderId=o1'))).status).toBe(200)
    expect((await GET(req())).status).toBe(403)
    expect(handleBankProofList).toHaveBeenCalledTimes(1)
  })

  it('refuses them in India and where the plan sells the scopes', async () => {
    holding('orders:read')
    expect((await GET(req('orderId=o1'))).status).toBe(403)
    Object.assign(store, { isIndia: false, sold: true })
    expect((await GET(req('orderId=o1'))).status).toBe(403)
    expect(handleBankProofList).not.toHaveBeenCalled()
  })
})
