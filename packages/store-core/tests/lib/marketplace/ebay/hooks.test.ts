import { describe, it, expect, vi } from 'vitest'

const store = vi.hoisted(() => ({ forgetBuyer: vi.fn(async () => 2), recordOrderExtras: vi.fn(async () => {}) }))
vi.mock('@/lib/marketplace/ebay/store', () => store)

import { ebayAdapter } from '@/lib/marketplace/ebay/adapter'
import { connectedFields } from './fake-ebay'

describe('eBay hooks in event processing', () => {
  const adapter = ebayAdapter({ mode: 'live', fields: connectedFields() })

  it('forgets the buyer of a deletion notice and leaves other events to normalize', async () => {
    expect(await adapter.handleEvent!({ key: 'k', type: 'account_deletion', externalOrderId: null, occurredAt: null, payload: { buyerRef: 'abc' } })).toBe(true)
    expect(store.forgetBuyer).toHaveBeenCalledWith('abc')
    expect(await adapter.handleEvent!({ key: 'k', type: 'order', externalOrderId: '1', occurredAt: null, payload: {} })).toBe(false)
  })

  it('keeps the currency and label address after the order is written', async () => {
    const o = { ebay: { foreign: { currency: 'USD' } } } as any
    await adapter.afterOrder('o1', o)
    expect(store.recordOrderExtras).toHaveBeenCalledWith('o1', o)
    await adapter.afterOrder('o2', {} as any)
    expect(store.recordOrderExtras).toHaveBeenCalledTimes(1)
  })
})
