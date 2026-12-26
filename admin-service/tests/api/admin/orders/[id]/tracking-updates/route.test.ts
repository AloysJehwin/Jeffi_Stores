import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/marketplace/order-guard', () => ({ marketplaceRefusalFor: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn() }))
vi.mock('@/lib/shipping/manual-tracking', () => ({ recordTrackingUpdate: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/orders/[id]/tracking-updates/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { adminApi } from '@/lib/i18n/api-text'
import { recordTrackingUpdate } from '@/lib/shipping/manual-tracking'

const ADMIN = { adminId: 'admin-1', role: 'admin', scopes: ['orders:write'] }
const PARAMS = { params: Promise.resolve({ id: 'order-1' }) }
const BODY = { status: 'in_transit', happenedAt: '2026-12-21T08:30:00.000Z', location: 'Leipzig hub', note: 'Cleared customs' }

const req = (body: unknown) =>
  new NextRequest('http://localhost/api/admin/orders/order-1/tracking-updates', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })

describe('POST /api/admin/orders/[id]/tracking-updates', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(marketplaceRefusalFor).mockResolvedValue(null)
    vi.mocked(adminApi).mockImplementation(async (key: string) => key)
    vi.mocked(recordTrackingUpdate).mockResolvedValue({ ok: true, id: 'u1', orderStatus: 'shipped' })
  })

  it('returns 401 without an admin', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await POST(req(BODY), PARAMS)).status).toBe(401)
  })

  it('needs orders:write', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await POST(req(BODY), PARAMS)).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('admin', ['orders:write'], 'orders:write')
    expect(recordTrackingUpdate).not.toHaveBeenCalled()
  })

  it('refuses a marketplace order', async () => {
    vi.mocked(marketplaceRefusalFor).mockResolvedValue('This is an AJIO order')
    expect((await POST(req(BODY), PARAMS)).status).toBe(409)
    expect(recordTrackingUpdate).not.toHaveBeenCalled()
  })

  it('rejects an unknown status', async () => {
    expect((await POST(req({ ...BODY, status: 'teleported' }), PARAMS)).status).toBe(400)
    expect(recordTrackingUpdate).not.toHaveBeenCalled()
  })

  it('records the update as the merchant', async () => {
    const res = await POST(req(BODY), PARAMS)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, id: 'u1', orderStatus: 'shipped' })
    expect(recordTrackingUpdate).toHaveBeenCalledWith('order-1', { ...BODY, source: 'merchant', createdByAdminId: 'admin-1' })
  })

  it('records an exception kept at its status, marked for attention', async () => {
    const body = { ...BODY, note: 'Held at customs: invoice missing', needsAttention: true }
    expect((await POST(req(body), PARAMS)).status).toBe(200)
    expect(recordTrackingUpdate).toHaveBeenCalledWith('order-1', { ...body, source: 'merchant', createdByAdminId: 'admin-1' })
    expect((await POST(req({ ...BODY, needsAttention: 'yes' }), PARAMS)).status).toBe(400)
  })

  it('passes the lib refusal through', async () => {
    vi.mocked(recordTrackingUpdate).mockResolvedValue({ ok: false, status: 409, key: 'ownCarrier.noTrackingYet' })
    const res = await POST(req(BODY), PARAMS)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('ownCarrier.noTrackingYet')
  })
})
