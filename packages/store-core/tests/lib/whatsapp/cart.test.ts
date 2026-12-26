import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: m.queryMany }))
vi.mock('@/lib/shared/customer-links', () => ({ customerBaseUrl: async () => 'https://shop.test' }))

import { catalogByRetailerId, resolveCart } from '@/lib/whatsapp/cart'

beforeEach(() => {
  vi.resetAllMocks()
  m.queryMany.mockResolvedValue([])
})

const item = (retailerId: string, quantity: number, price: number | null) => ({ retailerId, quantity, price, currency: 'INR', productId: null, variantId: null, name: null, sku: null, imageUrl: null })

describe('cart resolution', () => {
  it('finds a variant by sku first, then a product by sku', async () => {
    m.queryMany
      .mockResolvedValueOnce([{ variant_id: 'v1', product_id: 'p1', name: 'Nail', variant_name: '1 kg', slug: 'nail', sku: 'V-1', price: '50', mrp: '60', stock_status: 'In Stock', qty: '9', unit: 'kg', image_url: 'i.jpg' }])
      .mockResolvedValueOnce([{ product_id: 'p2', name: 'Saw', slug: 'saw', sku: 'P-2', price: '200', mrp: null, stock_status: null, qty: null, unit: null, image_url: null }])
    const found = await catalogByRetailerId(['V-1', 'P-2', 'NOPE'])
    expect(found.get('V-1')).toMatchObject({ productId: 'p1', variantId: 'v1', name: 'Nail 1 kg', price: 50, score: 1, url: 'https://shop.test/products/nail?sku=V-1' })
    expect(found.get('P-2')).toMatchObject({ productId: 'p2', variantId: null, price: 200 })
    expect(found.has('NOPE')).toBe(false)
  })

  it('fills matched lines, keeps nulls for unmatched ones and totals qty x price', async () => {
    m.queryMany.mockResolvedValueOnce([{ variant_id: 'v1', product_id: 'p1', name: 'Nail', variant_name: '1 kg', slug: 'nail', sku: 'V-1', price: '50', mrp: null, stock_status: 'In Stock', qty: null, unit: null, image_url: 'i.jpg' }]).mockResolvedValueOnce([])
    const out = await resolveCart({ type: 'cart', catalogId: 'c', note: null, total: null, currency: 'INR', items: [item('V-1', 2, 50), item('GONE', 1, 10)] })
    expect(out.items[0]).toMatchObject({ productId: 'p1', variantId: 'v1', name: 'Nail 1 kg', sku: 'V-1', imageUrl: 'i.jpg' })
    expect(out.items[1]).toMatchObject({ productId: null, name: null })
    expect(out.total).toBe(110)
  })

  it('counts a pack sold from five up as the five its price is for', async () => {
    const product = (id: string, sku: string) => ({ product_id: id, name: sku, slug: sku, sku, price: '23.60', mrp: null, stock_status: null, qty: null, unit: null, image_url: null })
    const unit = (id: string, name: string, factor: string, min_qty: string, is_base = true) => ({ product_id: id, variant_id: null, sub_variant_id: null, unit: name, factor, dimension: 'count', min_qty, qty_step: '1', is_base })
    m.queryMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([product('p1', 'FIVES'), product('p2', 'BOX'), product('p3', 'LOOSE')])
      .mockResolvedValueOnce([unit('p1', 'pack', '4', '5'), unit('p2', 'box', '10', '1'), unit('p3', 'box', '10', '1'), unit('p3', 'pc', '1', '1', false)])
    const cart = await resolveCart({ type: 'cart', catalogId: 'c', note: null, total: null, currency: 'INR', items: [item('FIVES', 2, 472), item('BOX', 3, 236), item('LOOSE', 1, 23.6)] })
    expect(cart.items.map(i => i.each)).toEqual([5, undefined, undefined])
    expect(cart.total).toBe(1675.6)
  })

  it('no prices means no total', async () => {
    m.queryMany.mockResolvedValue([])
    expect((await resolveCart({ type: 'cart', catalogId: null, note: null, total: null, currency: null, items: [item('A', 1, null)] })).total).toBeNull()
  })
})
