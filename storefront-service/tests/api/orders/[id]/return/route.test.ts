import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAnyUser: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  withTransaction: vi.fn().mockImplementation(async (fn: (client: any) => Promise<any>) => {
    const mockClient = { query: vi.fn().mockResolvedValue({ rows: [{ id: 'rr-new', type: 'refund' }], rowCount: 1 }) }
    return fn(mockClient)
  }),
}))
vi.mock('@/lib/email', () => ({
  sendReturnStatusEmail: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/shared/activity', () => ({
  logActivity: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/shared/auto-tasks', () => ({
  createAutoTask: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/catalog/return-policy', () => ({
  checkReturnEligibility: vi.fn(),
}))

import { GET, POST } from '@storefront/app/api/(public)/orders/[id]/return/route'
import * as jwt from '@/lib/auth/jwt'
import * as db from '@/lib/shared/db'
import * as returnPolicy from '@/lib/catalog/return-policy'

// ------------------------------------------------------------------ helpers

function makeRequest(body: unknown = {}) {
  return new Request('http://localhost/api/orders/order-123/return', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const AUTH_USER = { userId: 'user-456', email: 'test@example.com' }
const PARAMS = { params: Promise.resolve({ id: 'order-123' }) }

const DELIVERED_ORDER = {
  id: 'order-123',
  status: 'delivered',
  order_number: 'ORD-001',
  delivered_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(), // 2 days ago
  updated_at: new Date().toISOString(),
  user_id: 'user-456',
  customer_name: 'Test User',
  customer_email: 'test@example.com',
  first_name: 'Test',
  last_name: 'User',
  user_email: 'test@example.com',
}

const VALID_BODY = {
  type: 'refund',
  reason: 'defective',
  description: 'Item arrived broken',
  items: [{ order_item_id: 'oi-1' }],
}

function makeGetRequest() {
  return new Request('http://localhost/api/orders/order-123/return', {
    method: 'GET',
  })
}

describe('GET /api/orders/[id]/return', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(null)
    const res = await GET(makeGetRequest() as any, PARAMS)
    const body = await res.json()
    expect(res.status).toBe(401)
    expect(body.error).toMatch(/unauthorized/i)
  })

  it('returns returnRequest and monthlyLimitReached=false when no returns this month', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce(null) // no return request
      .mockResolvedValueOnce({ cnt: '0' }) // monthly count = 0
    const res = await GET(makeGetRequest() as any, PARAMS)
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.returnRequest).toBeNull()
    expect(body.monthlyLimitReached).toBe(false)
  })

  it('returns existing returnRequest and monthlyLimitReached=true when limit reached', async () => {
    const existingReturn = { id: 'rr-1', order_id: 'order-123', type: 'refund', status: 'pending' }
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce(existingReturn) // return request exists
      .mockResolvedValueOnce({ cnt: '1' }) // monthly count = 1 (limit)
    const res = await GET(makeGetRequest() as any, PARAMS)
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.returnRequest).toEqual(existingReturn)
    expect(body.monthlyLimitReached).toBe(true)
  })

  it('shows an older refund request, stored before its discount counted, at no more than the order cost', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ id: 'rr-1', order_id: 'order-123', type: 'refund', status: 'pending', order_total: '900.00' })
      .mockResolvedValueOnce({ cnt: '0' })
    vi.mocked(db.queryMany).mockResolvedValueOnce([{ refund_amount: '600.00' }, { refund_amount: '400.00' }] as any)
    const body = await (await GET(makeGetRequest() as any, PARAMS)).json()
    expect(body.refundBreakdown.grossRefund).toBe(900)
  })

  it('says whether the money of a refund went back: only once the order is marked refunded', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    const ask = async (request: Record<string, unknown>) => {
      vi.mocked(db.queryOne).mockResolvedValueOnce({ id: 'rr-1', order_id: 'order-123', status: 'completed', ...request }).mockResolvedValueOnce({ cnt: '0' })
      return (await (await GET(makeGetRequest() as any, PARAMS)).json()).refundSent
    }
    expect(await ask({ type: 'refund', order_payment_status: 'cod_collected' })).toBe(false)
    expect(await ask({ type: 'refund', order_payment_status: 'paid' })).toBe(false)
    expect(await ask({ type: 'refund', order_payment_status: 'refunded' })).toBe(true)
    expect(await ask({ type: 'replacement', order_payment_status: 'paid' })).toBeNull()
  })

  it('says nothing is owed for a refund return closed on an order nothing was paid for', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    const ask = async (request: Record<string, unknown>) => {
      vi.mocked(db.queryOne).mockResolvedValueOnce({ id: 'rr-1', order_id: 'order-123', type: 'refund', status: 'completed', ...request }).mockResolvedValueOnce({ cnt: '0' })
      return (await (await GET(makeGetRequest() as any, PARAMS)).json()).nothingPaid
    }
    expect(await ask({ paying_status: 'unpaid' })).toBe(true)
    expect(await ask({ paying_status: 'cod_pending' })).toBe(true)
    expect(await ask({ paying_status: 'paid' })).toBe(false)
    expect(await ask({ paying_status: 'cod_collected' })).toBe(false)
    expect(await ask({ paying_status: 'refunded' })).toBe(false)
    // Still under way, or a replacement: nothing to say yet.
    expect(await ask({ paying_status: 'unpaid', status: 'received' })).toBe(false)
    expect(await ask({ paying_status: 'unpaid', type: 'replacement' })).toBe(false)
  })

  it('gives the return form what each line of a delivered order gives back, and nothing before delivery', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    const order = { id: 'order-123', currency: 'INR', prices_include_tax: true, discount_amount: '0', business_discount_amount: '0' }
    vi.mocked(db.queryOne).mockResolvedValueOnce(null).mockResolvedValueOnce({ cnt: '0' }).mockResolvedValueOnce({ ...order, status: 'delivered' })
    vi.mocked(db.queryMany).mockResolvedValueOnce([{ id: 'oi-1', quantity: '2', unit_price: '899', tax_amount: '137.14', total_price: '1798', business_pct: '0' }] as any)
    vi.mocked(db.query).mockResolvedValueOnce({ rows: [] } as any)
    const form = await (await GET(makeGetRequest() as any, PARAMS)).json()
    expect(form.returnableLines).toEqual({ 'oi-1': 1798 })
    // The charge the form names, taken off once the return closes.
    expect(form.returnCharge).toBeGreaterThanOrEqual(0)

    vi.mocked(db.queryOne).mockResolvedValueOnce(null).mockResolvedValueOnce({ cnt: '0' }).mockResolvedValueOnce({ ...order, status: 'shipped' })
    const early = await (await GET(makeGetRequest() as any, PARAMS)).json()
    expect(early.returnableLines).toBeNull()
    expect(early.returnCharge).toBeNull()
  })

  it('returns 500 on database error', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne).mockRejectedValue(new Error('DB error'))
    const res = await GET(makeGetRequest() as any, PARAMS)
    expect(res.status).toBe(500)
  })
})

// ------------------------------------------------------------------ tests

describe('POST /api/orders/[id]/return', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(null)

    const res = await POST(makeRequest(VALID_BODY) as any, PARAMS)
    const body = await res.json()

    expect(res.status).toBe(401)
    expect(body.error).toMatch(/unauthorized/i)
  })

  it('returns 400 when type is invalid', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)

    const res = await POST(makeRequest({ type: 'exchange', reason: 'defective' }) as any, PARAMS)
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body.error).toMatch(/invalid type/i)
  })

  it('returns 400 when reason is invalid', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)

    const res = await POST(makeRequest({ type: 'refund', reason: 'i_changed_my_mind' }) as any, PARAMS)
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body.error).toMatch(/invalid reason/i)
  })

  it('returns 404 when order is not found', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne).mockResolvedValue(null)

    const res = await POST(makeRequest(VALID_BODY) as any, PARAMS)
    const body = await res.json()

    expect(res.status).toBe(404)
    expect(body.error).toMatch(/not found/i)
  })

  it('returns 400 when order is not delivered', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...DELIVERED_ORDER, status: 'shipped' })

    const res = await POST(makeRequest(VALID_BODY) as any, PARAMS)
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body.error).toMatch(/delivered/i)
  })

  it('rejects a digital line server-side', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(DELIVERED_ORDER)
    vi.mocked(db.queryMany).mockResolvedValue([
      { id: 'oi-1', product_id: 'p-1', product_name: 'Ebook', quantity: '1', unit_price: '100', is_digital: true },
    ])
    const res = await POST(makeRequest(VALID_BODY) as any, PARAMS)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/digital/i)
    expect(returnPolicy.checkReturnEligibility).not.toHaveBeenCalled()
  })

  it('returns 400 when outside return window', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(DELIVERED_ORDER)
    vi.mocked(db.queryMany).mockResolvedValue([
      {
        id: 'oi-1',
        product_id: 'p-1',
        variant_id: null,
        product_name: 'Item',
        variant_name: null,
        quantity: '1',
        unit_price: '100',
      },
    ]) // order_items validation (runs before eligibility check)
    vi.mocked(returnPolicy.checkReturnEligibility).mockResolvedValue({
      ok: false,
      reason: 'Return window has expired',
    } as any)

    const res = await POST(makeRequest(VALID_BODY) as any, PARAMS)
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body.error).toMatch(/window has expired/i)
  })

  it('returns 400 when a return request already exists', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce(DELIVERED_ORDER) // order
      .mockResolvedValueOnce({ id: 'rr-existing' }) // existing return request
    vi.mocked(db.queryMany).mockResolvedValue([
      {
        id: 'oi-1',
        product_id: 'p-1',
        variant_id: null,
        product_name: 'Item',
        variant_name: null,
        quantity: '1',
        unit_price: '100',
      },
    ]) // order_items validation (runs before eligibility check)
    vi.mocked(returnPolicy.checkReturnEligibility).mockResolvedValue({ ok: true } as any)

    const res = await POST(makeRequest(VALID_BODY) as any, PARAMS)
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body.error).toMatch(/already exists/i)
  })

  it('returns 400 when monthly return limit is reached', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce(DELIVERED_ORDER) // order
      .mockResolvedValueOnce(null) // no existing return request
      .mockResolvedValueOnce({ cnt: '1' }) // monthly count = 1 (limit reached)
    vi.mocked(db.queryMany).mockResolvedValue([
      {
        id: 'oi-1',
        product_id: 'p-1',
        variant_id: null,
        product_name: 'Item',
        variant_name: null,
        quantity: '1',
        unit_price: '100',
      },
    ]) // order_items validation (runs before eligibility check)
    vi.mocked(returnPolicy.checkReturnEligibility).mockResolvedValue({ ok: true } as any)

    const res = await POST(makeRequest(VALID_BODY) as any, PARAMS)
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body.error).toMatch(/1 is allowed per month/i)
  })

  it('happy path: creates return request and returns 201', async () => {
    const RETURN_REQUEST = {
      id: 'rr-new',
      order_id: 'order-123',
      user_id: 'user-456',
      type: 'refund',
      reason: 'defective',
      status: 'pending',
    }

    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce(DELIVERED_ORDER) // order
      .mockResolvedValueOnce(null) // no existing return request
      .mockResolvedValueOnce({ cnt: '0' }) // monthly count = 0
      .mockResolvedValueOnce(RETURN_REQUEST) // inserted return request
    vi.mocked(db.queryMany).mockResolvedValue([
      {
        id: 'oi-1',
        product_id: 'p-1',
        variant_id: null,
        product_name: 'Item',
        variant_name: null,
        quantity: '1',
        unit_price: '100',
      },
    ]) // order_items validation
    vi.mocked(db.query).mockResolvedValue({ rows: [], rowCount: 1 } as any)
    vi.mocked(returnPolicy.checkReturnEligibility).mockResolvedValue({ ok: true } as any)

    const res = await POST(makeRequest(VALID_BODY) as any, PARAMS)
    const body = await res.json()

    expect(res.status).toBe(201)
    expect(body.returnRequest).toBeDefined()
    expect(body.returnRequest.type).toBe('refund')
  })
})
