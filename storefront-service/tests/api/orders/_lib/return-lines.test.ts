import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))

import { returnableLineSums } from '@storefront/app/api/(public)/orders/_lib/return-lines'
import * as db from '@/lib/shared/db'

const lines = [
  { id: 'a', quantity: '2', unit_price: '1000', tax_amount: '360', total_price: '2000', business_pct: '0' },
  { id: 'b', quantity: '1', unit_price: '500', tax_amount: '90', total_price: '500', business_pct: '0' },
]

describe('returnableLineSums', () => {
  beforeEach(() => vi.clearAllMocks())

  it('gives each line its price, add-ons and a tax on top, less its share of the coupon', async () => {
    vi.mocked(db.queryMany).mockResolvedValueOnce(lines as any)
    vi.mocked(db.query).mockResolvedValueOnce({ rows: [{ id: 'a', total: 236 }] } as any)
    const sums = await returnableLineSums({ id: 'o1', currency: 'INR', prices_include_tax: false, discount_amount: '100', business_discount_amount: '0' })
    // a: 2 × 1000 + 236 add-on + 360 tax − 80 of the coupon; b: 500 + 90 − 20.
    expect(sums).toEqual({ a: 2516, b: 570 })
    expect(vi.mocked(db.query).mock.calls[0][0]).toMatch(/total_price \+ tax_amount/)
  })

  it('leaves a tax already in the prices where it is', async () => {
    vi.mocked(db.queryMany).mockResolvedValueOnce(lines as any)
    vi.mocked(db.query).mockResolvedValueOnce({ rows: [] } as any)
    expect(await returnableLineSums({ id: 'o1', prices_include_tax: true, discount_amount: '0' })).toEqual({ a: 2000, b: 500 })
  })

  it('never gives back less than nothing when the discounts are more than the goods', async () => {
    // 600 of goods, a 500 coupon and a 120 business discount: the line gave back -20.
    vi.mocked(db.queryMany).mockResolvedValueOnce([{ id: 'a', quantity: '1', unit_price: '600', tax_amount: '0', total_price: '600', business_pct: '20' }] as any)
    vi.mocked(db.query).mockResolvedValueOnce({ rows: [] } as any)
    expect(await returnableLineSums({ id: 'o1', currency: 'INR', prices_include_tax: true, discount_amount: '500', business_discount_amount: '120' })).toEqual({ a: 0 })
  })

  it("counts packs at the pack's price where the line stores a piece's", async () => {
    vi.mocked(db.queryMany).mockResolvedValueOnce([{ id: 'a', quantity: '3', unit_price: '22', tax_amount: '100.68', total_price: '660', business_pct: '0' }] as any)
    vi.mocked(db.query).mockResolvedValueOnce({ rows: [] } as any)
    expect(await returnableLineSums({ id: 'o1', prices_include_tax: true })).toEqual({ a: 660 })
  })

  it('has nothing for an order without lines', async () => {
    vi.mocked(db.queryMany).mockResolvedValueOnce([] as any)
    expect(await returnableLineSums({ id: 'o1' })).toEqual({})
    expect(db.query).not.toHaveBeenCalled()
  })
})
