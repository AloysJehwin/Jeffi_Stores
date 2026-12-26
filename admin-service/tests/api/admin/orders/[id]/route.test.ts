import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/lib/shared/customer-links', () => ({
  orderUrlById: vi.fn(async (id: string) => `https://acme.jeffistores.in/account/orders/${id}`),
}))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: vi.fn(async () => INDIA_REGION) }
})
vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
}))

vi.mock('@/lib/auth/scopes', () => ({
  hasScope: vi.fn(),
}))

vi.mock('@/lib/shared/validate', () => ({
  parseBody: vi.fn(),
  zNonEmpty: { optional: vi.fn() },
}))

vi.mock('@/lib/shared/mail-audit', () => ({
  sendAuditedMail: vi.fn().mockResolvedValue({ messageId: 'msg-1' }),
}))

const staff = vi.hoisted(() => ({ reads: '' }))
vi.mock('@/lib/i18n/content/staff', () => ({
  STAFF_PRODUCT_LINE: [],
  localizeForStaff: async (rows: any[]) => rows.map(r => ({ ...r, product_name: staff.reads + r.product_name })),
}))

vi.mock('@/lib/shipping/manual-tracking', () => ({ markManualDelivered: vi.fn(async () => {}) }))

vi.mock('@/lib/payments/razorpay', () => ({
  isRazorpayEnabled: vi.fn().mockReturnValue(false),
  getCentralRazorpay: vi.fn(),
}))

// ── Imports (after mocks) ─────────────────────────────────────────────────────

import { GET, PATCH } from '@admin/app/api/(admin)/admin/orders/[id]/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { queryOne, queryMany } from '@/lib/shared/db'
import { hasScope } from '@/lib/auth/scopes'
import { parseBody } from '@/lib/shared/validate'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const mockAuth = vi.mocked(authenticateAdmin)
const mockQueryOne = vi.mocked(queryOne)
const mockQueryMany = vi.mocked(queryMany)
const mockHasScope = vi.mocked(hasScope)
const mockParseBody = vi.mocked(parseBody)
const mockSendAuditedMail = vi.mocked(sendAuditedMail)

// ── Helpers ───────────────────────────────────────────────────────────────────

const adminPayload = {
  adminId: 'admin-1',
  username: 'testadmin',
  role: 'super_admin',
  scopes: ['orders'],
}

function makeRequest(method: string, id: string, body?: Record<string, unknown>) {
  return new NextRequest(`http://localhost/api/admin/orders/${id}`, {
    method,
    headers: {
      cookie: 'admin_sid=valid-token',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
}

const sampleOrder = {
  id: 'order-1',
  order_number: 'ORD-001',
  status: 'pending',
  total_amount: 500,
  customer_name: 'John Doe',
  shipping_address: null,
}

const sampleItems = [{ id: 'item-1', product_name: 'Widget', quantity: 2, unit_price: 250 }]

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('GET /api/admin/orders/[id]', () => {
  beforeEach(() => vi.resetAllMocks())

  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const req = makeRequest('GET', 'order-1')
    const res = await GET(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toMatch(/unauthorized/i)
  })

  it('returns 403 when scope is insufficient', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(false)
    const req = makeRequest('GET', 'order-1')
    const res = await GET(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/insufficient/i)
  })

  it('returns 404 when order not found', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(null)
    const req = makeRequest('GET', 'order-999')
    const res = await GET(req, { params: Promise.resolve({ id: 'order-999' }) })
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toMatch(/not found/i)
  })

  it('returns order with items on success', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(sampleOrder)
    mockQueryMany.mockResolvedValue(sampleItems)

    const req = makeRequest('GET', 'order-1')
    const res = await GET(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.order.id).toBe('order-1')
    expect(body.items).toHaveLength(1)
    expect(body.items[0].product_name).toBe('Widget')
  })

  it('names the products in the language of the staff member, and as they stand on the invoice for an editor', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(sampleOrder)
    mockQueryMany.mockResolvedValue(sampleItems)
    staff.reads = 'hi:'
    const name = async (query: string) => {
      const res = await GET(new NextRequest(`http://localhost/api/admin/orders/order-1${query}`), { params: Promise.resolve({ id: 'order-1' }) })
      return (await res.json()).items[0].product_name
    }
    expect([await name(''), await name('?names=stored')]).toEqual(['hi:Widget', 'Widget'])
    staff.reads = ''
  })

  it('returns empty items array when no items found', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(sampleOrder)
    mockQueryMany.mockResolvedValue([])

    const req = makeRequest('GET', 'order-1')
    const res = await GET(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.items).toEqual([])
  })
})

describe('PATCH /api/admin/orders/[id]', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    mockSendAuditedMail.mockResolvedValue({ messageId: 'msg-1' } as any)
  })

  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const req = makeRequest('PATCH', 'order-1', { status: 'shipped' })
    const res = await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(401)
  })

  it('returns 403 when scope is insufficient', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(false)
    const req = makeRequest('PATCH', 'order-1', { status: 'shipped' })
    const res = await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(403)
  })

  it('returns validation error when body is invalid', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    const errorResponse = new Response(JSON.stringify({ error: 'At least one field is required' }), { status: 422 })
    mockParseBody.mockReturnValue({ ok: false, response: errorResponse } as any)

    const req = makeRequest('PATCH', 'order-1', {})
    const res = await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(422)
  })

  it('returns ok on valid status update', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { status: 'shipped' } } as any)
    mockQueryOne.mockResolvedValue(null)

    const req = makeRequest('PATCH', 'order-1', { status: 'shipped' })
    const res = await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
  })

  it('stamps the matching lifecycle timestamp without clobbering an existing one', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { status: 'delivered' } } as any)
    mockQueryOne.mockResolvedValue(null)

    const req = makeRequest('PATCH', 'order-1', { status: 'delivered' })
    await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })

    const updateCall = mockQueryOne.mock.calls.find(c => String(c[0]).startsWith('UPDATE orders SET'))
    expect(updateCall).toBeDefined()
    expect(String(updateCall![0])).toContain('delivered_at = COALESCE(delivered_at, NOW())')
  })

  it("an order set to Delivered by hand has its own carrier's parcel delivered too", async () => {
    const { markManualDelivered } = await import('@/lib/shipping/manual-tracking')
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ gclid: null, gbraid: null, wbraid: null } as any)
    for (const status of ['shipped', 'delivered']) {
      mockParseBody.mockReturnValue({ ok: true, data: { status } } as any)
      await PATCH(makeRequest('PATCH', 'order-1', { status }), { params: Promise.resolve({ id: 'order-1' }) })
    }
    expect(markManualDelivered).toHaveBeenCalledTimes(1)
    expect(markManualDelivered).toHaveBeenCalledWith('order-1', 'admin-1')
  })

  it('granted stamps both granted_at and delivered_at', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { status: 'granted' } } as any)
    mockQueryOne.mockResolvedValue(null)

    const req = makeRequest('PATCH', 'order-1', { status: 'granted' })
    await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })

    const updateCall = mockQueryOne.mock.calls.find(c => String(c[0]).startsWith('UPDATE orders SET'))
    expect(String(updateCall![0])).toContain('granted_at = COALESCE(granted_at, NOW())')
    expect(String(updateCall![0])).toContain('delivered_at = COALESCE(delivered_at, NOW())')
  })

  it('does not stamp a timestamp for a status with no lifecycle column', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { status: 'processing' } } as any)
    mockQueryOne.mockResolvedValue(null)

    const req = makeRequest('PATCH', 'order-1', { status: 'processing' })
    await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })

    const updateCall = mockQueryOne.mock.calls.find(c => String(c[0]).startsWith('UPDATE orders SET'))
    expect(String(updateCall![0])).not.toContain('_at = COALESCE')
  })

  it('returns ok on awb_number update', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { awb_number: 'AWB123456' } } as any)
    mockQueryOne.mockResolvedValue(null)

    const req = makeRequest('PATCH', 'order-1', { awb_number: 'AWB123456' })
    const res = await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
  })

  it('a typed parcel number makes an own-carrier parcel outside India only', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { awb_number: '00340434161094042557' } } as any)
    mockQueryOne.mockResolvedValue(null)
    const updateSql = async () => {
      mockQueryOne.mockClear()
      await PATCH(makeRequest('PATCH', 'order-1', { awb_number: '00340434161094042557' }), { params: Promise.resolve({ id: 'order-1' }) })
      return String(mockQueryOne.mock.calls.find(c => String(c[0]).startsWith('UPDATE orders SET'))![0])
    }
    expect(await updateSql()).not.toContain('shipping_provider')
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    expect(await updateSql()).toContain(`shipping_provider = CASE WHEN shipping_provider = 'delhivery' THEN 'manual'`)
  })

  it('returns ok on notes update', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { notes: 'Handle with care' } } as any)
    mockQueryOne.mockResolvedValue(null)

    const req = makeRequest('PATCH', 'order-1', { notes: 'Handle with care' })
    const res = await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
  })

  it('returns 400 when updating EDD on a delivered order', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { estimated_delivery_date: '2025-12-31' } } as any)
    mockQueryOne.mockResolvedValueOnce({ status: 'delivered' })

    const req = makeRequest('PATCH', 'order-1', { estimated_delivery_date: '2025-12-31' })
    const res = await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/delivered/i)
  })

  it('returns ok on EDD update for non-delivered order, sends email when order has email', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { estimated_delivery_date: '2025-12-31' } } as any)
    // 1st queryOne: EDD guard — non-delivered status
    // 2nd queryOne: UPDATE
    // 3rd queryOne: order lookup for email
    mockQueryOne.mockResolvedValueOnce({ status: 'processing' }).mockResolvedValueOnce(null).mockResolvedValueOnce({
      order_number: 'ORD-001',
      id: 'order-1',
      email: 'customer@example.com',
      first_name: 'John',
    })

    const req = makeRequest('PATCH', 'order-1', { estimated_delivery_date: '2025-12-31' })
    const res = await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    const mail = mockSendAuditedMail.mock.calls.at(-1)![0] as any
    expect(mail.html).toContain('href="https://acme.jeffistores.in/account/orders/order-1"')
    expect(mail.html).toContain('31 Dec')
  })

  it('keeps the delivery day in the mail of a store far east of UTC', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'NZ', isIndia: false, ...defaultsForCountry('NZ') })
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { estimated_delivery_date: '2025-12-30' } } as any)
    mockQueryOne
      .mockResolvedValueOnce({ status: 'processing' })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ order_number: 'ORD-001', id: 'order-1', email: 'customer@example.com', first_name: 'John' })
    await PATCH(makeRequest('PATCH', 'order-1', { estimated_delivery_date: '2025-12-30' }), { params: Promise.resolve({ id: 'order-1' }) })
    const mail = mockSendAuditedMail.mock.calls.at(-1)![0] as any
    expect(mail.html).toContain('30 Dec')
    expect(mail.html).not.toContain('31 Dec')
  })

  it('returns ok on EDD update when order has no email (skips mail)', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { estimated_delivery_date: '2025-12-31' } } as any)
    mockQueryOne
      .mockResolvedValueOnce({ status: 'processing' })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ order_number: 'ORD-001', id: 'order-1', email: null, first_name: null })

    const req = makeRequest('PATCH', 'order-1', { estimated_delivery_date: '2025-12-31' })
    const res = await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(200)
  })

  it('returns ok on EDD update when EDD guard returns null (no current row)', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockParseBody.mockReturnValue({ ok: true, data: { estimated_delivery_date: '2025-12-31' } } as any)
    mockQueryOne
      .mockResolvedValueOnce(null) // EDD guard — order not found, non-delivered
      .mockResolvedValueOnce(null) // UPDATE
      .mockResolvedValueOnce(null) // order lookup for email — null

    const req = makeRequest('PATCH', 'order-1', { estimated_delivery_date: '2025-12-31' })
    const res = await PATCH(req, { params: Promise.resolve({ id: 'order-1' }) })
    expect(res.status).toBe(200)
  })
})
