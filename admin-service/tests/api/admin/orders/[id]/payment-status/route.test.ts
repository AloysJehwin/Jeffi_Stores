import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('@/lib/marketplace/order-guard', async orig => ({ ...(await orig<typeof import('@/lib/marketplace/order-guard')>()), marketplaceRefusalFor: vi.fn(async () => null) }))

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

vi.mock('@/lib/auth/scopes', () => ({
  hasScope: vi.fn(),
  isPlatformOwner: (role: string) => role === 'administrator' || role === 'super_admin',
}))

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}))
vi.mock('@/lib/orders/placement', () => ({ afterOrderPlaced: vi.fn(async () => {}), afterProcessing: vi.fn(async () => null) }))

const region = vi.hoisted(() => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => region)

// ── Imports (after mocks) ─────────────────────────────────────────────────────

import { PATCH } from '@admin/app/api/(admin)/admin/orders/[id]/payment-status/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query, queryOne } from '@/lib/shared/db'
import { afterOrderPlaced, afterProcessing } from '@/lib/orders/placement'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockQuery = vi.mocked(query)
const mockQueryOne = vi.mocked(queryOne)

const adminPayload = {
  adminId: 'admin-1',
  username: 'testadmin',
  role: 'super_admin',
  scopes: ['orders'],
}

function makeRequest(id = 'order-1', body: Record<string, unknown> = {}) {
  return new NextRequest(`http://localhost/api/admin/orders/${id}/payment-status`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie: 'admin_sid=valid' },
    body: JSON.stringify(body),
  })
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('PATCH /api/admin/orders/[id]/payment-status', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await PATCH(makeRequest('order-1', { payment_status: 'paid' }), {
      params: Promise.resolve({ id: 'order-1' }),
    })
    expect(res.status).toBe(401)
  })

  it('returns 403 when scope is insufficient', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(false)
    const res = await PATCH(makeRequest('order-1', { payment_status: 'paid' }), {
      params: Promise.resolve({ id: 'order-1' }),
    })
    expect(res.status).toBe(403)
  })

  it('returns 400 for invalid payment_status', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    const res = await PATCH(makeRequest('order-1', { payment_status: 'cancelled' }), {
      params: Promise.resolve({ id: 'order-1' }),
    })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/invalid payment_status/i)
  })

  it('returns 404 when order not found', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(null)
    const res = await PATCH(makeRequest('order-999', { payment_status: 'paid' }), {
      params: Promise.resolve({ id: 'order-999' }),
    })
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toMatch(/not found/i)
  })

  const ORDER = { id: 'order-1', order_number: 'ORD-1', status: 'confirmed', payment_status: 'unpaid' }
  const call = (body: Record<string, unknown>) =>
    PATCH(makeRequest('order-1', body), { params: Promise.resolve({ id: 'order-1' }) })

  it('updates payment status to paid and audits it', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(ORDER)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)

    const res = await call({ payment_status: 'paid', payment_mode: 'upi' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.payment_status).toBe('paid')
    // How it was paid stays with the order; the database puts the day in.
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('paid_via = COALESCE($3, paid_via)'), ['paid', 'order-1', 'upi', null])
    const audit = mockQuery.mock.calls.find(c => String(c[0]).includes('admin_audit_log'))
    expect(audit).toBeDefined()
    expect(JSON.parse(String(audit![1]![6]))).toMatchObject({ payment_mode: 'upi' })
  })

  it("keeps the day the money came in, by the store's own calendar", async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T19:00:00Z') }) // already the 26th in India
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(ORDER)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
    region.getStoreRegion.mockResolvedValue({ timeZone: 'Asia/Kolkata', isIndia: true })
    const day = async (paid_on: string, zone = 'Asia/Kolkata') => {
      mockQuery.mockClear()
      region.getStoreRegion.mockResolvedValue({ timeZone: zone, isIndia: zone === 'Asia/Kolkata' })
      const res = await call({ payment_status: 'paid', payment_mode: 'bank_transfer', paid_on })
      return res.status === 200 ? (mockQuery.mock.calls[0][1] as unknown[]).slice(2) : [res.status, (await res.json()).error, mockQuery.mock.calls.length]
    }
    // Noon there, so that the day is the same wherever it is read; today is now.
    expect(await day('2026-12-23')).toEqual(['bank_transfer', new Date('2026-12-23T06:30:00Z')])
    expect(await day('2026-12-26')).toEqual(['bank_transfer', new Date('2026-12-25T19:00:00Z')])
    expect(await day('2026-12-25', 'Europe/Berlin')).toEqual(['bank_transfer', new Date('2026-12-25T19:00:00Z')])
    // Tomorrow, no date, no such day.
    for (const [bad, zone] of [['2026-12-27'], ['2026-12-26', 'Europe/Berlin'], ['23.12.2026'], ['2026-02-30']]) expect(await day(bad, zone)).toEqual([400, 'Invalid paid_on', 0])
    vi.useRealTimers()
  })

  it('marks a partially paid invoice paid', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ ...ORDER, payment_status: 'partial' })
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
    expect((await call({ payment_status: 'paid' })).status).toBe(200)
  })

  it.each([
    ['bank_transfer', 'confirmed', 'placed'],
    ['manual_method', 'confirmed', 'placed'],
    ['manual_method', 'processing', 'shipment'],
    ['manual_method', 'pending', null],
    ['manual', 'confirmed', null],
    ['cod', 'confirmed', null],
  ])('an order by %s, %s: what an approved proof starts', async (payment_mode, status, starts) => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ ...ORDER, status, payment_status: 'pending', payment_mode })
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
    expect((await call({ payment_status: 'failed' })).status).toBe(200)
    expect([vi.mocked(afterOrderPlaced).mock.calls, vi.mocked(afterProcessing).mock.calls]).toEqual([[], []])

    expect((await call({ payment_status: 'paid' })).status).toBe(200)
    expect(String(mockQueryOne.mock.lastCall![0])).toContain('payment_mode')
    expect(vi.mocked(afterOrderPlaced).mock.calls).toEqual(starts === 'placed' ? [['order-1']] : [])
    expect(vi.mocked(afterProcessing).mock.calls).toEqual(starts === 'shipment' ? [['order-1']] : [])
  })

  it('refuses a bare "refunded" without an override', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ ...ORDER, payment_status: 'paid' })
    const res = await call({ payment_status: 'refunded' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/refund/i)
    expect(mockQuery).not.toHaveBeenCalledWith(expect.stringContaining('UPDATE orders'), expect.anything())
  })

  it('refuses a move outside the normal flow', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ ...ORDER, payment_status: 'paid' })
    const res = await call({ payment_status: 'unpaid' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/Cannot move payment from 'paid' to 'unpaid'/)
  })

  it('refuses changes on a terminal order without an override', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ ...ORDER, status: 'cancelled' })
    const res = await call({ payment_status: 'paid' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/cannot be modified/)
  })

  it('lets an owner override with a reason, and audits the override', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ ...ORDER, payment_status: 'paid' })
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
    const res = await call({ payment_status: 'refunded', payment_mode: 'cash', paid_on: '2026-12-01', override: true, override_reason: 'Refunded by bank outside the app' })
    expect(res.status).toBe(200)
    // The order keeps how and when it was paid.
    expect(mockQuery.mock.calls[0][1]).toEqual(['refunded', 'order-1', null, null])
    const audit = mockQuery.mock.calls.find(c => String(c[0]).includes('admin_audit_log'))
    expect(JSON.parse(String(audit![1]![6]))).toMatchObject({ override: true, reason: 'Refunded by bank outside the app' })
  })

  it('refuses an override from a non-owner', async () => {
    mockAuth.mockResolvedValue({ ...adminPayload, role: 'admin' })
    mockHasScope.mockReturnValue(true)
    const res = await call({ payment_status: 'refunded', override: true, override_reason: 'Refunded by bank outside the app' })
    expect(res.status).toBe(403)
    expect(mockQueryOne).not.toHaveBeenCalled()
  })

  it('requires an override reason', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    const res = await call({ payment_status: 'unpaid', override: true, override_reason: 'short' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/override_reason/)
  })

  it('treats the same status as a no-op', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ ...ORDER, payment_status: 'paid' })
    const res = await call({ payment_status: 'paid' })
    expect(res.status).toBe(200)
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it('returns 500 on DB error', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockRejectedValue(new Error('DB down'))

    const res = await PATCH(makeRequest('order-1', { payment_status: 'paid' }), {
      params: Promise.resolve({ id: 'order-1' }),
    })
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toMatch(/DB down/i)
  })
})
