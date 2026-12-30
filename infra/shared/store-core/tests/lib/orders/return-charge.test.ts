import { describe, it, expect, vi, beforeEach } from 'vitest'

const queryOne = vi.fn<(...a: any[]) => any>(async () => null)
const getBusinessValues = vi.fn<(...a: any[]) => any>(async () => ({ returnStandardCharge: 50 }))
vi.mock('@/lib/shared/db', () => ({ queryOne: (...a: any[]) => queryOne(...a) }))
vi.mock('@/lib/catalog/site-controls', () => ({ getBusinessValues: (...a: any[]) => getBusinessValues(...a) }))

import { returnChargeFor } from '@/lib/orders/return-charge'

beforeEach(() => {
  vi.clearAllMocks()
  queryOne.mockResolvedValue(null)
  getBusinessValues.mockResolvedValue({ returnStandardCharge: 50 })
})

describe('returnChargeFor', () => {
  it('keeps the return charge back without a withdrawal', async () => {
    expect(await returnChargeFor('o1')).toBe(50)
    const [sql, params] = queryOne.mock.calls[0]
    expect(sql).toMatch(/FROM withdrawal_requests w\s+WHERE w\.order_id = \$1 OR w\.order_id = \(SELECT o\.original_order_id FROM orders o WHERE o\.id = \$1\)/)
    expect(params).toEqual(['o1'])
  })

  it('keeps none once the shopper withdrew from the order or the one it replaced', async () => {
    queryOne.mockResolvedValueOnce({ '?column?': 1 })
    expect(await returnChargeFor('o1')).toBe(0)
  })

  it('looks nothing up without a charge or an order', async () => {
    getBusinessValues.mockResolvedValueOnce({ returnStandardCharge: 0 })
    expect(await returnChargeFor('o1')).toBe(0)
    // A charge below zero counts as none.
    getBusinessValues.mockResolvedValueOnce({ returnStandardCharge: -5 })
    expect(await returnChargeFor('o1')).toBe(0)
    expect(await returnChargeFor(null)).toBe(50)
    expect(queryOne).not.toHaveBeenCalled()
  })
})
