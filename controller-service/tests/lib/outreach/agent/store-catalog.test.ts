import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ handler: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: h.queryOne, queryMany: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/customer-agent/tools', () => ({ getCustomerTool: (name: string) => ({ name, handler: h.handler }) }))
vi.mock('@controller/lib/outreach/agent/store/checkout', () => ({ productLink: async (slug: string) => `https://shop.example/products/${slug}` }))

import { getProduct, searchProducts, toProductRef } from '@controller/lib/outreach/agent/store/catalog'

beforeEach(() => vi.resetAllMocks())

describe('what the calling assistant says a product costs', () => {
  it('names the pack a price is for, and that the options start there', async () => {
    h.handler.mockResolvedValueOnce({ products: [{ id: 'p1', name: 'Nails', price: '236.00', price_per: 'box' }, { id: 'p2', name: 'Mug', price: '100.00', price_from: true }, { id: 'p3', name: 'Cup', price: '25.00' }] })
    const found = await searchProducts('nails', 5)
    expect(found.map(p => [p.name, p.price, p.pricePer, p.priceFrom])).toEqual([
      ['Nails', '₹236', 'box', undefined],
      ['Mug', '₹100', undefined, true],
      ['Cup', '₹25', undefined, undefined],
    ])
    h.handler.mockResolvedValueOnce({ id: 'p1', name: 'Nails', price: '236.00', price_per: 'box' })
    expect(await getProduct('nails')).toMatchObject({ price: '₹236', price_per: 'box' })
  })

  it('has the pack in the price a script fills in', async () => {
    h.queryOne.mockResolvedValue({ id: 'p1', name: 'Nails', slug: 'nails', price: '236.00', pack: 'box', stock_status: 'In Stock' })
    expect(await toProductRef('nails')).toMatchObject({ price: '₹236 / box', inStock: true })
    h.queryOne.mockResolvedValue({ id: 'p3', name: 'Cup', slug: 'cup', price: '25.00', pack: null, stock_status: null })
    expect((await toProductRef('cup'))?.price).toBe('₹25')
  })
})
