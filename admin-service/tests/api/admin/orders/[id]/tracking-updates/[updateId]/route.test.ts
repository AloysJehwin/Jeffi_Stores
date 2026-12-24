import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/marketplace/order-guard', () => ({ marketplaceRefusalFor: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn() }))
vi.mock('@/lib/shipping/manual-tracking', () => ({ editTrackingUpdate: vi.fn(), deleteTrackingUpdate: vi.fn() }))

import { PATCH, DELETE } from '@admin/app/api/(admin)/admin/orders/[id]/tracking-updates/[updateId]/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { adminApi } from '@/lib/i18n/api-text'
import { deleteTrackingUpdate, editTrackingUpdate } from '@/lib/shipping/manual-tracking'

const ADMIN = { adminId: 'admin-1', role: 'admin', scopes: ['orders:write'] }
const UPDATE_ID = '3f2b8c1e-9a4d-4b7e-8c21-5d6e7f809a1b'
const params = (updateId = UPDATE_ID) => ({ params: Promise.resolve({ id: 'order-1', updateId }) })

const req = (method: string, body?: unknown) =>
  new NextRequest(`http://localhost/api/admin/orders/order-1/tracking-updates/${UPDATE_ID}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  })

describe('/api/admin/orders/[id]/tracking-updates/[updateId]', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(marketplaceRefusalFor).mockResolvedValue(null)
    vi.mocked(adminApi).mockImplementation(async (key: string) => key)
    vi.mocked(editTrackingUpdate).mockResolvedValue({ ok: true })
    vi.mocked(deleteTrackingUpdate).mockResolvedValue({ ok: true })
  })

  it('PATCH returns 401 without an admin', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await PATCH(req('PATCH', { note: 'x' }), params())).status).toBe(401)
  })

  it('PATCH needs orders:write', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await PATCH(req('PATCH', { note: 'x' }), params())).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('admin', ['orders:write'], 'orders:write')
    expect(editTrackingUpdate).not.toHaveBeenCalled()
  })

  it('PATCH answers 404 for an id that is not a uuid', async () => {
    expect((await PATCH(req('PATCH', { note: 'x' }), params('nope'))).status).toBe(404)
    expect(editTrackingUpdate).not.toHaveBeenCalled()
  })

  it('PATCH refuses a marketplace order', async () => {
    vi.mocked(marketplaceRefusalFor).mockResolvedValue('This is a Flipkart order')
    expect((await PATCH(req('PATCH', { note: 'x' }), params())).status).toBe(409)
    expect(editTrackingUpdate).not.toHaveBeenCalled()
  })

  it('PATCH rejects an unknown status', async () => {
    expect((await PATCH(req('PATCH', { status: 'lost_at_sea' }), params())).status).toBe(400)
  })

  it('PATCH fixes the update', async () => {
    const body = { status: 'delivered', happenedAt: '2026-12-22T15:00:00.000Z', location: 'Berlin', note: null }
    const res = await PATCH(req('PATCH', body), params())
    expect(res.status).toBe(200)
    expect(editTrackingUpdate).toHaveBeenCalledWith('order-1', UPDATE_ID, body)
  })

  it('PATCH sets or clears the attention mark alone', async () => {
    await PATCH(req('PATCH', { needsAttention: false }), params())
    expect(editTrackingUpdate).toHaveBeenCalledWith('order-1', UPDATE_ID, { needsAttention: false })
    expect((await PATCH(req('PATCH', { needsAttention: 1 }), params())).status).toBe(400)
  })

  it('PATCH words a lib refusal in the admin language', async () => {
    vi.mocked(editTrackingUpdate).mockResolvedValue({ ok: false, status: 400, key: 'ownCarrier.locationTooLong', values: { max: 120 } })
    const res = await PATCH(req('PATCH', { note: 'x' }), params())
    expect(res.status).toBe(400)
    expect(adminApi).toHaveBeenCalledWith('ownCarrier.locationTooLong', { max: 120 })
    expect((await res.json()).error).toBe('ownCarrier.locationTooLong')
  })

  it('DELETE needs orders:write', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await DELETE(req('DELETE'), params())).status).toBe(403)
    expect(deleteTrackingUpdate).not.toHaveBeenCalled()
  })

  it('DELETE removes the update', async () => {
    const res = await DELETE(req('DELETE'), params())
    expect(res.status).toBe(200)
    expect(deleteTrackingUpdate).toHaveBeenCalledWith('order-1', UPDATE_ID)
  })
})
