import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
const controls = vi.hoisted(() => ({ getBusinessValues: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => controls)

import { fitToCart } from '@/lib/orders/cart-limit'

const lines = (...ids: string[]) => ids.map(product_id => ({ product_id }))

beforeEach(() => {
  vi.clearAllMocks()
  controls.getBusinessValues.mockResolvedValue({ maxCartProducts: 2 })
})

describe('fitToCart', () => {
  it('lets everything through without a limit', async () => {
    controls.getBusinessValues.mockResolvedValue({ maxCartProducts: null })
    const r = await fitToCart('u1', lines('a', 'b', 'c'))
    expect(r).toMatchObject({ max: null, total: 3, fit: 3 })
    expect(r.skip.size).toBe(0)
    expect(db.queryMany).not.toHaveBeenCalled()
  })

  it('fills the room left in order and names the rest', async () => {
    db.queryMany.mockResolvedValueOnce([{ product_id: 'x' }]).mockResolvedValueOnce([
      { id: 'b', name: 'Bowl' },
      { id: 'c', name: 'Cups' },
    ])
    const r = await fitToCart('u1', lines('a', 'b', 'c'))
    expect(r).toMatchObject({ max: 2, total: 3, fit: 1, names: ['Bowl', 'Cups'] })
    expect([...r.skip]).toEqual(['b', 'c'])
  })

  it('counts a product already in the cart as fitting and dedupes lines', async () => {
    db.queryMany.mockResolvedValueOnce([{ product_id: 'a' }, { product_id: 'x' }])
    const r = await fitToCart('u1', lines('a', 'a'))
    expect(r).toMatchObject({ total: 1, fit: 1 })
    expect(r.skip.size).toBe(0)
  })

  it('leaves everything out when the cart is already full', async () => {
    db.queryMany.mockResolvedValueOnce([{ product_id: 'x' }, { product_id: 'y' }]).mockResolvedValueOnce([
      { id: 'a', name: 'Apple' },
      { id: 'b', name: 'Bowl' },
    ])
    const r = await fitToCart('u1', lines('a', 'b'))
    expect(r).toMatchObject({ fit: 0, names: ['Apple', 'Bowl'] })
  })
})
