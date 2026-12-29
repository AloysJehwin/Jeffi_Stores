import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
const controls = vi.hoisted(() => ({ getBusinessValues: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => controls)

import { cartFullFor, cartLimitError, fitToCart } from '@/lib/orders/cart-limit'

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
    expect([...r.skip]).toEqual(['b::', 'c::'])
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

describe('what counts as one item', () => {
  const bolt = (variant_id: string | null, sub_variant_id: string | null = null) => ({ product_id: 'bolt', variant_id, sub_variant_id })

  it('counts every variant and sub-variant of one product', async () => {
    expect(await cartLimitError([bolt('m6', 'zinc'), bolt('m6', 'black')])).toBeNull()
    expect(await cartLimitError([bolt('m6', 'zinc'), bolt('m6', 'black'), bolt('m8')])).toMatch(/at most 2 different items/)
  })

  it('counts the same item once, whatever the pack', async () => {
    expect(await cartLimitError([bolt('m6'), bolt('m6'), bolt('m8')])).toBeNull()
  })

  it('refuses another size in a full cart but takes more of one already there', async () => {
    db.queryMany.mockResolvedValue([bolt('m6'), bolt('m8')])
    expect(await cartFullFor('u1', bolt('m10'))).toBe(2)
    expect(await cartFullFor('u1', bolt('m6', 'zinc'))).toBe(2)
    expect(await cartFullFor('u1', bolt('m8'))).toBeNull()
  })

  it('names the sizes a refill leaves out', async () => {
    db.queryMany.mockReset().mockResolvedValueOnce([bolt('m6')]).mockResolvedValueOnce([
      { id: 'bolt', name: 'Hex bolt' },
      { id: 'm10', name: 'M10' },
      { id: 'zinc', name: 'Zinc' },
    ])
    const r = await fitToCart('u1', [bolt('m6'), bolt('m8'), bolt('m10', 'zinc')])
    expect(r).toMatchObject({ max: 2, total: 3, fit: 2, names: ['Hex bolt M10 Zinc'] })
    expect([...r.skip]).toEqual(['bolt:m10:zinc'])
  })
})
