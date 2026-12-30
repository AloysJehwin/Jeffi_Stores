import { describe, it, expect, vi, beforeEach } from 'vitest'

const resolveRequestTenant = vi.fn()
const storedRazorpayKeys = vi.fn()
const query = vi.fn()
const controlPlanePool = vi.fn(() => ({ query }))
const pinnedTenantSlug = vi.fn<(...a: any[]) => string | null>(() => null)

vi.mock('@/lib/shared/db', () => ({ resolveRequestTenant: (...a: any[]) => resolveRequestTenant(...a) }))
vi.mock('@/lib/integrations/resolve', () => ({ storedRazorpayKeys: (...a: any[]) => storedRazorpayKeys(...a) }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => controlPlanePool() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ FLAGSHIP_TENANT_ID: 'flag' }))
vi.mock('@/lib/service-routing', () => ({ pinnedTenantSlug: () => pinnedTenantSlug() }))

import { razorpayAccountFor } from '@/lib/payments/rzp-account'

beforeEach(() => {
  resolveRequestTenant.mockReset()
  storedRazorpayKeys.mockReset()
  query.mockReset()
  pinnedTenantSlug.mockReset().mockReturnValue(null)
})

describe('razorpayAccountFor', () => {
  it('central when no tenant resolved and not pinned', async () => {
    resolveRequestTenant.mockResolvedValue(null)
    expect(await razorpayAccountFor()).toEqual({ kind: 'central', tenantId: null, slug: null, ownFlag: false })
  })
  it('throws when a store pod cannot resolve its tenant', async () => {
    resolveRequestTenant.mockResolvedValue(null)
    pinnedTenantSlug.mockReturnValue('myslug')
    await expect(razorpayAccountFor()).rejects.toThrow(/Store myslug/)
  })
  it('central for the flagship tenant, with no collection-mode lookup', async () => {
    resolveRequestTenant.mockResolvedValue({ tenantId: 'flag' })
    expect(await razorpayAccountFor()).toMatchObject({ kind: 'central', tenantId: null })
    expect(query).not.toHaveBeenCalled()
  })
  it('route when store has no own keys (own_razorpay false)', async () => {
    resolveRequestTenant.mockResolvedValue({ tenantId: 't1', slug: 's1' })
    query.mockResolvedValue({ rows: [{ own_razorpay: false }] })
    const r = await razorpayAccountFor()
    expect(r).toEqual({ kind: 'route', tenantId: 't1', slug: 's1', ownFlag: false })
    expect(storedRazorpayKeys).not.toHaveBeenCalled()
  })
  it('own when flag set and keys present', async () => {
    resolveRequestTenant.mockResolvedValue({ tenantId: 't1', slug: 's1' })
    query.mockResolvedValue({ rows: [{ own_razorpay: true }] })
    storedRazorpayKeys.mockResolvedValue({ keyId: 'k' })
    const r = await razorpayAccountFor()
    expect(r).toEqual({ kind: 'own', tenantId: 't1', slug: 's1', ownFlag: true })
  })
  it('route when flag set but keys fetch fails/null', async () => {
    resolveRequestTenant.mockResolvedValue({ tenantId: 't1', slug: null })
    query.mockResolvedValue({ rows: [{ own_razorpay: true }] })
    storedRazorpayKeys.mockRejectedValue(new Error('no keys'))
    const r = await razorpayAccountFor()
    expect(r).toEqual({ kind: 'route', tenantId: 't1', slug: null, ownFlag: true })
  })
  it('ownFlag false when the tenants query fails', async () => {
    resolveRequestTenant.mockResolvedValue({ tenantId: 't1', slug: 's1' })
    query.mockRejectedValue(new Error('db'))
    const r = await razorpayAccountFor()
    expect(r).toEqual({ kind: 'route', tenantId: 't1', slug: 's1', ownFlag: false })
  })
})
