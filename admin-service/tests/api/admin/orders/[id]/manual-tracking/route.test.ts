import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/marketplace/order-guard', () => ({ marketplaceRefusalFor: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn() }))
vi.mock('@/lib/shipping/manual-tracking', () => ({ setManualTracking: vi.fn(), removeManualTracking: vi.fn() }))

import { PUT, DELETE } from '@admin/app/api/(admin)/admin/orders/[id]/manual-tracking/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { adminApi } from '@/lib/i18n/api-text'
import { removeManualTracking, setManualTracking } from '@/lib/shipping/manual-tracking'

const ADMIN = { adminId: 'admin-1', role: 'admin', scopes: ['orders:write'] }
const PARAMS = { params: Promise.resolve({ id: 'order-1' }) }
const BODY = { carrier: 'DHL Express', trackingNumber: '1234567890', trackingUrl: 'https://www.dhl.com/track?id=1234567890', shippedAt: '2026-12-20T10:00:00.000Z' }

const req = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/api/admin/orders/order-1/manual-tracking', {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  })

describe('/api/admin/orders/[id]/manual-tracking', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(marketplaceRefusalFor).mockResolvedValue(null)
    vi.mocked(adminApi).mockImplementation(async (key: string) => key)
    vi.mocked(setManualTracking).mockResolvedValue({ ok: true, created: true })
    vi.mocked(removeManualTracking).mockResolvedValue({ ok: true })
  })

  it('PUT returns 401 without an admin', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await PUT(req('PUT', BODY), PARAMS)).status).toBe(401)
  })

  it('PUT needs orders:write', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await PUT(req('PUT', BODY), PARAMS)).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('admin', ['orders:write'], 'orders:write')
    expect(setManualTracking).not.toHaveBeenCalled()
  })

  it('PUT refuses a marketplace order', async () => {
    vi.mocked(marketplaceRefusalFor).mockResolvedValue('This is a Myntra order')
    const res = await PUT(req('PUT', BODY), PARAMS)
    expect(res.status).toBe(409)
    expect(marketplaceRefusalFor).toHaveBeenCalledWith('order-1', 'shipment_update')
    expect(setManualTracking).not.toHaveBeenCalled()
  })

  it('PUT rejects a body without a tracking number', async () => {
    const res = await PUT(req('PUT', { carrier: 'UPS' }), PARAMS)
    expect(res.status).toBe(400)
    expect(setManualTracking).not.toHaveBeenCalled()
  })

  it('PUT saves the tracking with the admin as author', async () => {
    const res = await PUT(req('PUT', BODY), PARAMS)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, created: true })
    expect(setManualTracking).toHaveBeenCalledWith('order-1', { ...BODY, createdByAdminId: 'admin-1' })
  })

  it('PUT passes the lib refusal through', async () => {
    vi.mocked(setManualTracking).mockResolvedValue({ ok: false, status: 409, key: 'ownCarrier.hasCourier' })
    const res = await PUT(req('PUT', BODY), PARAMS)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('ownCarrier.hasCourier')
  })

  it('DELETE needs orders:write', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await DELETE(req('DELETE'), PARAMS)).status).toBe(403)
    expect(removeManualTracking).not.toHaveBeenCalled()
  })

  it('DELETE removes the tracking', async () => {
    const res = await DELETE(req('DELETE'), PARAMS)
    expect(res.status).toBe(200)
    expect(removeManualTracking).toHaveBeenCalledWith('order-1')
  })

  it('DELETE returns 409 when the order has no own tracking', async () => {
    vi.mocked(removeManualTracking).mockResolvedValue({ ok: false, status: 409, key: 'ownCarrier.noOwnTracking' })
    expect((await DELETE(req('DELETE'), PARAMS)).status).toBe(409)
  })
})
