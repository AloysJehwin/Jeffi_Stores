import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ getClient: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
vi.mock('@/lib/orders/inventory', () => ({ logStockMovement: vi.fn(async () => {}), recomputeStockStatusForProduct: vi.fn(async () => {}) }))
vi.mock('@/lib/catalog/stock-level', () => ({ changeStock: vi.fn(async () => ({ before: 0, after: 0 })) }))
vi.mock('@/lib/catalog/google-taxonomy', () => ({ resolveGoogleCategory: vi.fn() }))
vi.mock('@/lib/admin-agent/region', () => ({ storeRegion: vi.fn() }))

import { adjustInventory } from '@/lib/admin-agent/actions/catalog'
import { changeStock } from '@/lib/catalog/stock-level'
import { logStockMovement } from '@/lib/orders/inventory'

const act = (payload: unknown) => ({ id: 'a1', admin_id: 'ad1', conversation_id: 'c1', kind: 'adjust_inventory', payload }) as any

function client(row: { inventory_quantity: number; tracked: boolean } | null) {
  const c = {
    query: vi.fn(async (sql: string) => (sql.includes('FOR UPDATE') ? { rows: row ? [row] : [] } : { rows: [] })),
    release: vi.fn(),
  }
  db.getClient.mockResolvedValue(c)
  return c
}
const sqls = (c: { query: any }) => c.query.mock.calls.map((x: any[]) => String(x[0]))

beforeEach(() => vi.clearAllMocks())

describe('adjustInventory (the assistant corrects a stock)', () => {
  it('changes the stock and its shelves in one step, inside the transaction', async () => {
    const c = client({ inventory_quantity: 10, tracked: false })
    const r = await adjustInventory(act({ productId: 'p1', delta: -3, reason: 'broken' }))
    expect(r).toEqual({ result: { productId: 'p1', previous: 10, delta: -3, current: 7 }, error: null })
    expect(changeStock).toHaveBeenCalledWith(c, { productId: 'p1', variantId: null, subVariantId: null }, { kind: 'correction', by: -3, before: 10, tracked: false })
    expect(sqls(c)).toContain('UPDATE products SET updated_at = NOW() WHERE id = $1::uuid')
    expect(vi.mocked(logStockMovement).mock.calls[0][1]).toMatchObject({ quantityChange: -3, notes: 'Agent adjustment: broken' })
    expect(sqls(c).at(-1)).toBe('COMMIT')
    expect(c.release).toHaveBeenCalled()
  })

  it('leaves the shelves of a batch or serial product to its batches', async () => {
    const c = client({ inventory_quantity: 4, tracked: true })
    await adjustInventory(act({ productId: 'p1', delta: 2, reason: 'found' }))
    expect(vi.mocked(changeStock).mock.calls[0][2]).toMatchObject({ tracked: true })
    expect(sqls(c)).toContain('COMMIT')
  })

  it('refuses a change below zero, a broken delta and an unknown product', async () => {
    let c = client({ inventory_quantity: 2, tracked: false })
    expect((await adjustInventory(act({ productId: 'p1', delta: -3, reason: 'x' }))).error).toBe('Adjustment would drop stock to -1')
    expect(sqls(c)).toContain('ROLLBACK')
    expect((await adjustInventory(act({ productId: 'p1', delta: 1.5, reason: 'x' }))).error).toBe('Invalid delta')
    c = client(null)
    expect((await adjustInventory(act({ productId: 'p9', delta: 1, reason: 'x' }))).error).toBe('Product not found')
    expect(changeStock).not.toHaveBeenCalled()
  })

  it('rolls back when the stock change fails', async () => {
    const c = client({ inventory_quantity: 2, tracked: false })
    vi.mocked(changeStock).mockRejectedValueOnce(new RangeError("Stock can't go below 0 (-1)"))
    expect((await adjustInventory(act({ productId: 'p1', delta: 1, reason: 'x' }))).error).toBe("Stock can't go below 0 (-1)")
    expect(sqls(c)).toContain('ROLLBACK')
    expect(sqls(c)).not.toContain('COMMIT')
  })
})
