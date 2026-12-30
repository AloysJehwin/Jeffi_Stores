import { describe, it, expect, vi, beforeEach } from 'vitest'

const po = vi.hoisted(() => ({ recordPurchaseOrder: vi.fn(), flagAjioCreditNote: vi.fn(), flagCreditNote: vi.fn() }))
vi.mock('@/lib/marketplace/purchase-order', () => po)
vi.mock('@/lib/marketplace/returns', () => ({ recordMarketplaceReturn: vi.fn() }))
vi.mock('@/lib/marketplace/stock', () => ({ pushStockAfterOrderEvent: vi.fn() }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: vi.fn() }))

import { afterOrderEvent } from '@/lib/marketplace/order-events'

const outcome = (o: object = {}) => ({ marketplaceOrderId: 'mo1', orderId: 'o1', orderNumber: 'ORD-1', created: false, applied: true, status: 'shipped', ...o }) as any
const order = (o: object = {}) => ({ channel: 'ebay', externalOrderId: 'E1', lines: [], ...o }) as any

describe('after an order event', () => {
  beforeEach(() => vi.clearAllMocks())

  it('asks for a credit note when money went back after the goods left, and only then', async () => {
    await afterOrderEvent(order({ creditNote: 'refunded the buyer after sending' }), outcome())
    expect(po.flagCreditNote).toHaveBeenCalledWith('ebay', 'o1', 'refunded the buyer after sending', 'ORD-1')
    await afterOrderEvent(order(), outcome())
    await afterOrderEvent(order({ creditNote: 'x' }), outcome({ applied: false }))
    expect(po.flagCreditNote).toHaveBeenCalledTimes(1)
  })
})
