import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), pool: {} }))
vi.mock('@/lib/catalog/product-addons', async orig => ({ ...(await orig<any>()), loadOrderAddons: vi.fn() }))

import { queryOne } from '@/lib/shared/db'
import { loadOrderAddons } from '@/lib/catalog/product-addons'
import { withSlipExtras } from '@/lib/documents/packing-slip-extras'

const order = {
  id: 'o1',
  order_number: 'ORD-1',
  created_at: '2026-12-26T03:19:33Z',
  customer_name: 'Erika Beispiel',
  shipping_address: null,
  items: [{ product_name: 'Laptop Stand', quantity: 3, unit_price: 1499, total_price: 4497 }],
  total_amount: 4670.9,
  shipping_amount: 4.9,
}
const service = { kind: 'service', name: 'Assembly service', product_name: 'Laptop Stand', variant_name: 'Grey', quantity: 3, unit_price: 40, total_price: 120, hsn_code: '998731', gst_rate: 18, taxable_amount: 101.69 }

beforeEach(() => {
  vi.mocked(queryOne).mockResolvedValue({ cod_fee_amount: 49, business_discount_amount: 0, currency: 'EUR' })
  vi.mocked(loadOrderAddons).mockResolvedValue([service] as never)
})

describe('withSlipExtras', () => {
  it('adds the paid services as lines and the cash fee, so that the slip adds up to its total', async () => {
    const slip = await withSlipExtras(order)
    expect(slip.items).toHaveLength(2)
    expect(slip.items[1]).toMatchObject({ product_name: 'Assembly service — for Laptop Stand - Grey', quantity: 3, total_price: 120, is_service: true })
    const sum = slip.items.reduce((s, i) => s + i.total_price, 0) + slip.shipping_amount! + slip.cod_fee_amount! - slip.business_discount_amount!
    expect(sum).toBeCloseTo(slip.total_amount, 2)
    expect(slip.currency).toBe('EUR')
  })

  it('carries a tax that comes on top of the prices, read from the order as saved', async () => {
    const lines = [{ name: 'Sales tax', rate: 8.25, taxable: 100, amount: 8.25 }]
    vi.mocked(queryOne).mockImplementation((async (sql: string) =>
      /tax_lines/.test(sql) ? { cod_fee_amount: 0, business_discount_amount: 0, currency: 'USD', tax_lines: lines, prices_include_tax: false } : { cod_fee_amount: 0, business_discount_amount: 0, currency: 'USD' }) as never)
    vi.mocked(loadOrderAddons).mockResolvedValue([])
    const slip = await withSlipExtras(order)
    expect(slip).toMatchObject({ tax_lines: lines, prices_include_tax: false })
  })

  it('leaves what the caller read as it is', async () => {
    vi.mocked(loadOrderAddons).mockResolvedValue([])
    const slip = await withSlipExtras({ ...order, currency: 'INR', business_discount_amount: 12 })
    expect(slip).toMatchObject({ currency: 'INR', business_discount_amount: 12 })
    expect(slip.items).toEqual(order.items)
  })
})
