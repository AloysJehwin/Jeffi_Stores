import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// The monthly return limit is India's: a store in Europe can't cap the right of withdrawal.

vi.mock('server-only', () => ({}))
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => store.region }))
const db = vi.hoisted(() => {
  const client = { query: vi.fn() }
  return { client, queryOne: vi.fn(), queryMany: vi.fn(async (): Promise<unknown[]> => []), withTransaction: vi.fn(async (fn: (c: any) => any) => fn(client)) }
})
vi.mock('@/lib/shared/db', () => ({ queryOne: db.queryOne, queryMany: db.queryMany, withTransaction: db.withTransaction }))
vi.mock('@/lib/catalog/product-addons', () => ({ addonTotalsByItem: vi.fn(async () => new Map()) }))
vi.mock('@/lib/email', () => ({ sendReturnStatusEmail: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn(async () => {}) }))
vi.mock('@/lib/catalog/return-policy', () => ({ checkReturnEligibility: vi.fn(async () => ({ ok: true })) }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: vi.fn(async () => {}) }))

import { createReturnRequest, monthlyLimitApplies } from '@/lib/orders/returns'

const abroad = (country: string) => ({ country, isIndia: false, ...defaultsForCountry(country) })
const ORDER = {
  id: 'o1',
  status: 'delivered',
  order_number: 'ORD-1',
  delivered_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
  user_id: 'u1',
  customer_name: 'Cara',
  customer_email: 'c@acme.test',
  first_name: 'Cara',
  last_name: 'Lee',
  user_email: 'cara@acme.test',
}
const ITEM = { id: 'oi1', product_id: 'p1', variant_id: 'v1', product_name: 'Widget', variant_name: 'Red', quantity: '3', unit_price: '100', is_digital: false }
const INPUT = { type: 'refund', reason: 'defective', description: 'broken', image_urls: ['u1'], items: [{ order_item_id: 'oi1', quantity: 1 }] }

// The order, no open request, this month's count at the limit, then its items.
function atTheLimit() {
  db.queryOne.mockResolvedValueOnce(ORDER).mockResolvedValueOnce(null).mockResolvedValueOnce({ cnt: '1' })
  db.queryMany.mockResolvedValueOnce([ITEM])
  db.client.query.mockResolvedValue({ rows: [{ id: 'rr1' }] })
}

beforeEach(() => {
  vi.clearAllMocks()
  delete process.env.MONTHLY_RETURN_LIMIT
})

describe('monthlyLimitApplies', () => {
  it('is off in Germany and the UK, on in India and the US', async () => {
    for (const [region, applies] of [[abroad('DE'), false], [abroad('GB'), false], [INDIA_REGION, true], [abroad('US'), true]] as const) {
      store.region = region
      expect(await monthlyLimitApplies()).toBe(applies)
    }
  })
})

describe('createReturnRequest at the monthly limit', () => {
  it('goes through in a German store', async () => {
    store.region = abroad('DE')
    atTheLimit()
    const r = await createReturnRequest('u1', 'o1', INPUT as any)
    expect(r.ok).toBe(true)
  })

  it('is turned away in an Indian store, as before', async () => {
    store.region = INDIA_REGION
    atTheLimit()
    expect(await createReturnRequest('u1', 'o1', INPUT as any)).toEqual({
      ok: false,
      status: 400,
      error: 'You have already used your return or replacement for this month. Only 1 is allowed per month.',
    })
  })
})
