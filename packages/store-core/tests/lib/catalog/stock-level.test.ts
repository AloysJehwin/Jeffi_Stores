import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/catalog/shelf', () => ({
  decrementNonPerishableShelfStock: vi.fn(async () => {}),
  restoreNonPerishableShelfStock: vi.fn(async () => {}),
  upsertShelfStock: vi.fn(async () => {}),
}))

import { changeStock, leafOf, shelvedOf } from '@/lib/catalog/stock-level'
import { decrementNonPerishableShelfStock, restoreNonPerishableShelfStock, upsertShelfStock } from '@/lib/catalog/shelf'

const plain = { productId: 'p1', variantId: null, subVariantId: null }

// A client holding one line: its stock (read FOR UPDATE) and what all its shelves hold.
function line(stock: number, shelved = 0) {
  return {
    query: vi.fn(async (sql: string, _p?: any[]) => {
      if (sql.includes('FOR UPDATE')) return { rows: [{ inventory_quantity: String(stock) }] }
      if (sql.includes('SUM(quantity)')) return { rows: [{ q: String(shelved) }] }
      return { rows: [], rowCount: 1 }
    }),
  }
}
const updates = (c: ReturnType<typeof line>) => c.query.mock.calls.filter(([sql]) => String(sql).startsWith('UPDATE'))

beforeEach(() => vi.clearAllMocks())

describe('leafOf', () => {
  it('is the most specific line of a grain', () => {
    expect(leafOf({ productId: 'p', variantId: 'v', subVariantId: 's' })).toEqual({ table: 'product_sub_variants', id: 's' })
    expect(leafOf({ productId: 'p', variantId: 'v', subVariantId: null })).toEqual({ table: 'product_variants', id: 'v' })
    expect(leafOf(plain)).toEqual({ table: 'products', id: 'p1' })
  })

  it('sums every shelf of the grain', async () => {
    const c = line(0, 7.5)
    expect(await shelvedOf(c, { productId: 'p', variantId: 'v', subVariantId: null })).toBe(7.5)
    expect(c.query.mock.calls[0][1]).toEqual(['p', 'v', null])
  })
})

describe('changeStock: one change for the stock and its shelves', () => {
  it('sale: takes from the stock and from the bins the packer picks', async () => {
    const c = line(10)
    expect(await changeStock(c, plain, { kind: 'sale', by: -5, before: 10, warehouseId: 'w1', referenceId: 'o1' })).toEqual({ before: 10, after: 5 })
    expect(updates(c)).toEqual([['UPDATE products SET inventory_quantity = inventory_quantity - $1 WHERE id = $2', [5, 'p1']]])
    expect(c.query.mock.calls.some(([sql]) => String(sql).includes('FOR UPDATE'))).toBe(false)
    expect(decrementNonPerishableShelfStock).toHaveBeenCalledWith(c, 'p1', null, null, 5, 'w1', 'o1')
  })

  it('channel sale: the same, from any warehouse', async () => {
    const c = line(4)
    const g = { productId: 'p1', variantId: 'v1', subVariantId: null }
    await changeStock(c, g, { kind: 'channel_sale', by: -1, warehouseId: null, referenceId: 'o2' })
    expect(updates(c)[0]).toEqual(['UPDATE product_variants SET inventory_quantity = inventory_quantity - $1 WHERE id = $2', [1, 'v1']])
    expect(decrementNonPerishableShelfStock).toHaveBeenCalledWith(c, 'p1', 'v1', null, 1, null, 'o2')
  })

  it('return: back into the stock and to the bin it left', async () => {
    const c = line(2)
    const g = { productId: 'p1', variantId: 'v1', subVariantId: 's1' }
    expect(await changeStock(c, g, { kind: 'return', by: 3, warehouseId: 'w1', referenceId: 'o1' })).toEqual({ before: 2, after: 5 })
    expect(updates(c)[0]).toEqual(['UPDATE product_sub_variants SET inventory_quantity = inventory_quantity + $1 WHERE id = $2', [3, 's1']])
    expect(restoreNonPerishableShelfStock).toHaveBeenCalledWith(c, 'p1', 'v1', 's1', 3, 'w1', 'o1')
    expect(upsertShelfStock).not.toHaveBeenCalled()
  })

  it('purchase to a location: placed there, never above the stock', async () => {
    const c = line(10, 4)
    await changeStock(c, plain, { kind: 'purchase', by: 5, locationId: 'l1' })
    expect(upsertShelfStock).toHaveBeenCalledWith(c, { locationId: 'l1', productId: 'p1', variantId: null, subVariantId: null, quantity: 5, mode: 'add' })

    vi.clearAllMocks()
    // Shelves already over the stock (old data): only what fits goes on.
    const over = line(10, 14)
    await changeStock(over, plain, { kind: 'purchase', by: 5, locationId: 'l1' })
    expect(vi.mocked(upsertShelfStock).mock.calls[0][1]).toMatchObject({ quantity: 1 })
  })

  it('purchase without a location: the units wait as not placed yet', async () => {
    const c = line(10, 4)
    await changeStock(c, plain, { kind: 'purchase', by: 5 })
    expect(updates(c)).toHaveLength(1)
    expect(upsertShelfStock).not.toHaveBeenCalled()
    expect(decrementNonPerishableShelfStock).not.toHaveBeenCalled()
  })

  it('count: sets the stock, and the shelves give up only what is over it', async () => {
    const c = line(12, 10)
    expect(await changeStock(c, plain, { kind: 'count', to: 7, warehouseId: 'w1' })).toEqual({ before: 12, after: 7 })
    expect(c.query.mock.calls[0]).toEqual(['SELECT inventory_quantity FROM products WHERE id = $1 FOR UPDATE', ['p1']])
    expect(updates(c)[0]).toEqual(['UPDATE products SET inventory_quantity = inventory_quantity - $1 WHERE id = $2', [5, 'p1']])
    expect(decrementNonPerishableShelfStock).toHaveBeenCalledWith(c, 'p1', null, null, 3, 'w1', null)
  })

  it('count up: more stock, nothing taken off the shelves', async () => {
    const c = line(12, 10)
    await changeStock(c, plain, { kind: 'count', to: 20 })
    expect(updates(c)[0][1]).toEqual([8, 'p1'])
    expect(decrementNonPerishableShelfStock).not.toHaveBeenCalled()
  })

  it('correction: units not placed go first', async () => {
    const c = line(5, 2)
    await changeStock(c, plain, { kind: 'correction', by: -2, before: 5 })
    expect(updates(c)[0][1]).toEqual([2, 'p1'])
    expect(decrementNonPerishableShelfStock).not.toHaveBeenCalled()

    const full = line(5, 5)
    await changeStock(full, plain, { kind: 'correction', by: -2, before: 5 })
    expect(decrementNonPerishableShelfStock).toHaveBeenCalledWith(full, 'p1', null, null, 2, undefined, null)
  })

  it('import: an unchanged stock writes nothing', async () => {
    const c = line(9, 9)
    expect(await changeStock(c, plain, { kind: 'import', to: 9 })).toEqual({ before: 9, after: 9 })
    expect(updates(c)).toHaveLength(0)
  })

  it('import of a lower stock trims the shelves like a count', async () => {
    const c = line(9, 9)
    await changeStock(c, plain, { kind: 'import', to: 6 })
    expect(decrementNonPerishableShelfStock).toHaveBeenCalledWith(c, 'p1', null, null, 3, undefined, null)
  })

  it('a batch or serial product only changes its count: its shelves follow its batches', async () => {
    const c = line(9, 9)
    await changeStock(c, plain, { kind: 'import', to: 4, tracked: true })
    await changeStock(c, plain, { kind: 'return', by: 1, before: 4, tracked: true })
    expect(updates(c)).toHaveLength(2)
    expect(decrementNonPerishableShelfStock).not.toHaveBeenCalled()
    expect(restoreNonPerishableShelfStock).not.toHaveBeenCalled()
  })

  it('never takes the stock below zero', async () => {
    const c = line(10)
    await expect(changeStock(c, plain, { kind: 'sale', by: -11, before: 10 })).rejects.toThrow(RangeError)
    await expect(changeStock(c, plain, { kind: 'count', to: -1, before: 10 })).rejects.toThrow(RangeError)
    expect(updates(c)).toHaveLength(0)
  })

  it('lets a return land on a stock already below zero; what takes stock or counts below zero is still refused', async () => {
    const c = line(-3)
    expect(await changeStock(c, plain, { kind: 'return', by: 1 })).toEqual({ before: -3, after: -2 })
    expect(updates(c)).toHaveLength(1)
    await expect(changeStock(c, plain, { kind: 'sale', by: -1, before: -3 })).rejects.toThrow(RangeError)
    await expect(changeStock(c, plain, { kind: 'count', to: -1, before: -3 })).rejects.toThrow(RangeError)
    await expect(changeStock(c, plain, { kind: 'return', by: NaN, before: -3 })).rejects.toThrow(RangeError)
    expect(updates(c)).toHaveLength(1)
  })

  it('keeps measured amounts to their decimals', async () => {
    const c = line(2.5, 2.5)
    expect(await changeStock(c, plain, { kind: 'count', to: 1.25 })).toEqual({ before: 2.5, after: 1.25 })
    expect(updates(c)[0][1]).toEqual([1.25, 'p1'])
    expect(decrementNonPerishableShelfStock).toHaveBeenCalledWith(c, 'p1', null, null, 1.25, undefined, null)
  })
})
