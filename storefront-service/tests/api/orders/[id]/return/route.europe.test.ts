import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// The return page's monthly-limit flag: never raised in a store in Europe, as before in India.

const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => store.region }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: vi.fn(async () => ({ userId: 'user-456', email: 'test@example.com' })) }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(async () => []), withTransaction: vi.fn() }))
vi.mock('@/lib/email', () => ({ sendReturnStatusEmail: vi.fn() }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: vi.fn() }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn() }))
vi.mock('@/lib/catalog/return-policy', () => ({ checkReturnEligibility: vi.fn() }))

import { GET } from '@storefront/app/api/(public)/orders/[id]/return/route'
import * as db from '@/lib/shared/db'

const PARAMS = { params: Promise.resolve({ id: 'order-123' }) }
const get = async () => (await GET(new Request('http://localhost/api/orders/order-123/return') as any, PARAMS)).json()

beforeEach(() => {
  vi.clearAllMocks()
  delete process.env.MONTHLY_RETURN_LIMIT
  // No open request; one return already this month.
  vi.mocked(db.queryOne).mockResolvedValueOnce(null).mockResolvedValueOnce({ cnt: '1' })
})

describe('GET /api/orders/[id]/return monthly limit by store country', () => {
  it('is never reached in a German store', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    expect((await get()).monthlyLimitReached).toBe(false)
  })

  it('is reached in an Indian store', async () => {
    store.region = INDIA_REGION
    expect((await get()).monthlyLimitReached).toBe(true)
  })
})

describe('GET /api/orders/[id]/return after a withdrawal', () => {
  it('names no return charge on the refund', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    vi.mocked(db.queryOne)
      .mockReset()
      .mockResolvedValueOnce({ id: 'rr-1', type: 'refund', status: 'approved', image_urls: null, order_total: '120', order_payment_status: 'paid', paying_status: 'paid' })
      .mockResolvedValueOnce({ cnt: '0' })
      .mockResolvedValueOnce({ id: 'order-123', status: 'return_requested', currency: 'EUR' })
      .mockResolvedValueOnce({ '?column?': 1 })
    vi.mocked(db.queryMany).mockResolvedValueOnce([{ refund_amount: '120', quantity: 1 }])
    expect((await get()).refundBreakdown).toEqual({ grossRefund: 120, charge: 0, netRefund: 120 })
    expect(vi.mocked(db.queryOne).mock.calls[3]).toEqual([expect.stringContaining('FROM withdrawal_requests'), ['order-123']])
  })
})
