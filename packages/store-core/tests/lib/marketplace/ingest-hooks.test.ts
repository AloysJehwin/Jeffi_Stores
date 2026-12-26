import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
const adapter = vi.hoisted(() => ({ current: null as any }))
vi.mock('@/lib/shared/db', () => ({ ...db, withTransaction: vi.fn() }))
vi.mock('@/lib/marketplace/upsert', () => ({ upsertMarketplaceOrder: vi.fn(async () => ({ marketplaceOrderId: 'mo1', orderId: 'o1', orderNumber: 'ORD-1' })) }))
vi.mock('@/lib/marketplace/order-events', () => ({ afterOrderEvent: vi.fn() }))
vi.mock('@/lib/marketplace/order-adapter', () => ({ resolveOrderAdapter: vi.fn(async () => adapter.current) }))

import { processEvent } from '@/lib/marketplace/ingest'
import { upsertMarketplaceOrder } from '@/lib/marketplace/upsert'

const row = (over: Record<string, unknown> = {}) => ({ id: 'e1', channel: 'flipkart', event_key: 'k1', event_type: 'order', external_order_id: 'X-1', occurred_at: null, payload: {}, source: 'push', attempts: 1, ...over })
const order = { channel: 'flipkart', externalOrderId: 'X-1', status: 'accepted', lines: [] }

beforeEach(() => {
  vi.clearAllMocks()
  db.query.mockResolvedValue({ rows: [] })
})

describe('channel hooks in event processing', () => {
  it('lets the adapter handle an event about no order, without normalising it', async () => {
    const handleEvent = vi.fn(async (e: any) => e.type === 'account_deletion')
    adapter.current = { handleEvent, normalize: vi.fn(() => null) }
    db.queryOne.mockResolvedValueOnce(row({ event_type: 'account_deletion', external_order_id: null, payload: { buyerRef: 'abc' } }))
    expect(await processEvent('e1')).toEqual({ outcome: 'done' })
    expect(handleEvent.mock.calls[0][0]).toMatchObject({ type: 'account_deletion', payload: { buyerRef: 'abc' } })
    expect(adapter.current.normalize).not.toHaveBeenCalled()
  })

  it('runs the adapter after the order is written, with the order id', async () => {
    const afterOrder = vi.fn(async () => {})
    adapter.current = { handleEvent: vi.fn(async () => false), normalize: vi.fn(() => order), afterOrder }
    db.queryOne.mockResolvedValueOnce(row())
    expect(await processEvent('e1')).toEqual({ outcome: 'done', orderNumber: 'ORD-1' })
    expect(upsertMarketplaceOrder).toHaveBeenCalled()
    expect(afterOrder).toHaveBeenCalledWith('o1', order)
  })
})
