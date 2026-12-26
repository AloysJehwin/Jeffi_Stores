// A reply to a proposed order change: for an order not paid yet it speaks of what the customer pays instead.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ queryOne: vi.fn(), queryMany: vi.fn(async () => []) }))
vi.mock('@/lib/shared/db', () => db)
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => null) }))
vi.mock('@/lib/shared/customer-links', () => ({ orderUrlById: vi.fn(async (id: string) => `https://shop.test/account/orders/${id}`) }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: vi.fn(async () => {}) }))
vi.mock('@/lib/orders/adjustment-decision', () => ({ confirmAdjustment: vi.fn(), rejectAdjustment: vi.fn() }))

import { orderAdjustment } from '@/lib/replies/scenarios/order-adjustment'
import { confirmAdjustment } from '@/lib/orders/adjustment-decision'

const row = { id: 'adj1', order_id: 'o1', status: 'pending_customer', settlement_type: 'none', net_diff: '-472.00', old_total: '944.00', new_total: '472.00', order_number: 'ORD-9', currency: 'INR' }
const ctx = { ref_id: 'adj1', entity_id: 'o1', userId: null } as any

describe('order change replies', () => {
  beforeEach(() => vi.clearAllMocks())

  it('an order not paid yet: the customer pays the new total instead, and is told so when they agree', async () => {
    db.queryOne.mockResolvedValue({ ...row, payment_status: 'unpaid' })
    const s = (await orderAdjustment.snapshot(ctx))!
    expect(orderAdjustment.describe(s)).toContain("The order isn't paid yet: they would pay ₹472 instead of ₹944.")
    vi.mocked(confirmAdjustment).mockResolvedValue({ ok: true, settlement: 'none' })
    expect(await orderAdjustment.execute('approve', {}, s, ctx)).toEqual({ ok: true, close: true, text: 'Done, order ORD-9 is updated. You pay ₹472 instead of ₹944.' })
  })

  it('an order paid already whose difference is waived: what they pay does not change', async () => {
    db.queryOne.mockResolvedValue({ ...row, payment_status: 'paid' })
    const s = (await orderAdjustment.snapshot(ctx))!
    expect(orderAdjustment.describe(s)).toContain('What they pay does not change.')
    vi.mocked(confirmAdjustment).mockResolvedValue({ ok: true, settlement: 'none' })
    expect((await orderAdjustment.execute('approve', {}, s, ctx)).text).toBe('Done, order ORD-9 is updated.')
  })
})
