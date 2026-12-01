import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: vi.fn() }))
vi.mock('@/lib/payments/wallet', () => ({ getTenantWallet: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/financial/wallet/topup/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { getTenantWallet } from '@/lib/payments/wallet'
import { billingTenantId } from '@/lib/tenancy/tenant-context'

const req = () => new NextRequest('http://localhost/api/admin/financial/wallet/topup')

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(billingTenantId).mockResolvedValue('t1')
})

describe('GET /api/admin/financial/wallet/topup', () => {
  it('returns 401 when unauthenticated', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await GET(req())).status).toBe(401)
    expect(getTenantWallet).not.toHaveBeenCalled()
  })

  it('returns 503 when the store cannot be resolved', async () => {
    vi.mocked(billingTenantId).mockRejectedValue(new Error('no store'))
    const res = await GET(req())
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'Store unavailable' })
    expect(getTenantWallet).not.toHaveBeenCalled()
  })

  it('returns the wallet of the billing tenant', async () => {
    vi.mocked(billingTenantId).mockResolvedValue('t9')
    vi.mocked(getTenantWallet).mockResolvedValue({ balanceInr: 700, ledger: [{ id: 'l1' }] } as any)
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ balanceInr: 700, ledger: [{ id: 'l1' }] })
    expect(getTenantWallet).toHaveBeenCalledWith('t9')
  })

  it('lets a wallet failure propagate', async () => {
    vi.mocked(getTenantWallet).mockRejectedValue(new Error('db'))
    await expect(GET(req())).rejects.toThrow('db')
  })
})
