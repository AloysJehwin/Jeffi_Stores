import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant: vi.fn(), billingTenantId: vi.fn() }))
vi.mock('@/lib/payments/wallet', async orig => ({ ...(await orig<typeof import('@/lib/payments/wallet')>()), getWalletBalance: vi.fn() }))
vi.mock('@/lib/auth/account-security', () => ({ requireStepUp: vi.fn(async () => null) }))
vi.mock('@/lib/payments/razorpay', () => ({ getCentralRazorpay: vi.fn(), isRazorpayEnabled: vi.fn() }))
vi.mock('@/lib/integrations/central', () => ({ centralRazorpay: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/financial/wallet/topup/create-order/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { resolveTenant, billingTenantId } from '@/lib/tenancy/tenant-context'
import { getWalletBalance } from '@/lib/payments/wallet'
import { requireStepUp } from '@/lib/auth/account-security'
import { getCentralRazorpay, isRazorpayEnabled } from '@/lib/payments/razorpay'
import { centralRazorpay } from '@/lib/integrations/central'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region'
import { getStoreRegion } from '@/lib/region/store-region-server'

const ADMIN = { adminId: 'a1', role: 'admin', scopes: ['delhivery'] }
const create = vi.fn()
const req = (body?: unknown) =>
  new NextRequest('http://localhost/api/admin/financial/wallet/topup/create-order', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? 'not json' : JSON.stringify(body),
  })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(centralRazorpay).mockResolvedValue({ key_id: 'rzp_test_key', key_secret: 's' } as any)
  vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
  vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
  vi.mocked(hasScope).mockReturnValue(true)
  vi.mocked(requireStepUp).mockResolvedValue(null as any)
  vi.mocked(billingTenantId).mockResolvedValue('abcdef12-0000')
  vi.mocked(resolveTenant).mockResolvedValue({ tenantId: 'abcdef12-0000', slug: 'acme' } as any)
  vi.mocked(getWalletBalance).mockResolvedValue({ balanceInr: 0, unlimited: false } as any)
  vi.mocked(isRazorpayEnabled).mockResolvedValue(true)
  vi.mocked(getCentralRazorpay).mockResolvedValue({ orders: { create } } as any)
  create.mockResolvedValue({ id: 'order_1' })
})

describe('POST /api/admin/financial/wallet/topup/create-order', () => {
  it('sends a store abroad to its owner in the Jeffi console', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    const res = await POST(req({ amountInr: 1000 }))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('Jeffi console')
    expect(create).not.toHaveBeenCalled()
  })

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await POST(req({ amountInr: 1000 }))).status).toBe(401)
    expect(create).not.toHaveBeenCalled()
  })

  it('returns 403 without delhivery:write', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await POST(req({ amountInr: 1000 }))).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('admin', ['delhivery'], 'delhivery:write')
    expect(create).not.toHaveBeenCalled()
  })

  it('returns 503 when the store cannot be resolved', async () => {
    vi.mocked(billingTenantId).mockRejectedValue(new Error('no store'))
    const res = await POST(req({ amountInr: 1000 }))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'Store unavailable' })
    expect(create).not.toHaveBeenCalled()
  })

  it('returns 409 for an unlimited wallet, which never needs a top-up', async () => {
    vi.mocked(getWalletBalance).mockResolvedValue({ balanceInr: 0, unlimited: true } as any)
    const res = await POST(req({ amountInr: 1000 }))
    expect(res.status).toBe(409)
    expect(create).not.toHaveBeenCalled()
  })

  it('returns the step-up response when the sign-in policy asks for one', async () => {
    vi.mocked(requireStepUp).mockResolvedValue(new Response(null, { status: 401 }) as any)
    expect((await POST(req({ amountInr: 1000 }))).status).toBe(401)
    expect(create).not.toHaveBeenCalled()
  })

  it('returns 400 when online payments are off', async () => {
    vi.mocked(isRazorpayEnabled).mockResolvedValue(false)
    const res = await POST(req({ amountInr: 1000 }))
    expect(res.status).toBe(400)
    expect(create).not.toHaveBeenCalled()
  })

  it.each([[{ amountInr: 0 }], [{ amountInr: -50 }], [{ amountInr: 'abc' }], [{}], [undefined]])('returns 400 for a non-positive amount (%j)', async (body) => {
    const res = await POST(req(body))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'amountInr must be positive' })
    expect(create).not.toHaveBeenCalled()
  })

  it('creates a platform order for credit + 18% GST in paise and returns the breakdown', async () => {
    const res = await POST(req({ amountInr: 1000 }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      razorpayOrderId: 'order_1',
      amount: 118000,
      currency: 'INR',
      key_id: 'rzp_test_key',
      credit: 1000,
      gst: 180,
      total: 1180,
    })
    const arg = create.mock.calls[0][0]
    expect(arg.amount).toBe(118000)
    expect(arg.currency).toBe('INR')
    expect(arg.receipt).toMatch(/^wtop-abcdef12-/)
    expect(arg.receipt.length).toBeLessThanOrEqual(40)
    expect(arg.notes).toMatchObject({ purpose: 'wallet_topup', tenant_id: 'abcdef12-0000' })
  })

  it('rounds fractional amounts to whole paise', async () => {
    const res = await POST(req({ amountInr: 333.33 }))
    const body = await res.json()
    expect(body.gst).toBe(60)
    expect(body.total).toBe(393.33)
    expect(body.amount).toBe(39333)
  })

  it('returns 500 with the Razorpay description when the order fails', async () => {
    create.mockRejectedValue({ error: { description: 'Rate limited' } })
    const res = await POST(req({ amountInr: 500 }))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Rate limited' })
  })
})
