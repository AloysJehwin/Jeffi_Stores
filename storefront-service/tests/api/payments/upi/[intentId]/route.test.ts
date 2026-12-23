import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const authenticateAnyUser = vi.hoisted(() => vi.fn())
const handleUpiStatus = vi.hoisted(() => vi.fn())

vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser }))
vi.mock('@/lib/payments/upi/handlers', () => ({ handleUpiStatus }))
// No tenant (India) unless a test names one.
const resolveTenant = vi.hoisted(() => vi.fn(async (): Promise<any> => null))
vi.mock('@/lib/tenancy/tenant-context', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/tenancy/tenant-context')>()),
  resolveTenant,
}))

import { GET } from '@storefront/app/api/(public)/payments/upi/[intentId]/route'

const get = () =>
  GET(new NextRequest('http://localhost/api/payments/upi/i1'), { params: Promise.resolve({ intentId: 'i1' }) })

describe('GET /api/payments/upi/[intentId]', () => {
  beforeEach(() => {
    authenticateAnyUser.mockResolvedValue({ userId: 'u1' })
    handleUpiStatus.mockResolvedValue(NextResponse.json({ status: 'processing' }))
  })

  it('401s when unauthenticated', async () => {
    authenticateAnyUser.mockResolvedValue(null)
    expect((await get()).status).toBe(401)
    expect(handleUpiStatus).not.toHaveBeenCalled()
  })

  it('returns the intent status scoped to the caller', async () => {
    expect(await (await get()).json()).toEqual({ status: 'processing' })
    expect(handleUpiStatus).toHaveBeenCalledWith('i1', { kind: 'customer', userId: 'u1' })
  })

  it('passes a not-found response through', async () => {
    handleUpiStatus.mockResolvedValue(NextResponse.json({ error: 'Not found' }, { status: 404 }))
    expect((await get()).status).toBe(404)
  })

  it('409s outside India before auth, and reaches no handler', async () => {
    resolveTenant.mockResolvedValueOnce({ tenantId: 't-de', slug: 'acme', displayName: 'Acme', country: 'DE' })
    const res = await get()
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('not_available_in_region')
    expect(authenticateAnyUser).not.toHaveBeenCalled()
    expect(handleUpiStatus).not.toHaveBeenCalled()
  })
})
