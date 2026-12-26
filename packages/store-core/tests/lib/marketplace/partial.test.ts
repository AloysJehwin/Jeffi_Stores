import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/orders/inventory', () => ({
  logStockMovement: vi.fn(async () => {}),
  recomputeStockStatusForProduct: vi.fn(async () => {}),
}))
vi.mock('@/lib/catalog/shelf', () => ({ restoreNonPerishableShelfStock: vi.fn(async () => {}) }))

import { releaseCancelledUnits, type KnownUnit } from '@/lib/marketplace/partial'
import { restoreNonPerishableShelfStock } from '@/lib/catalog/shelf'

const unit = (n: number): KnownUnit => ({
  external_line_id: 'L1',
  unit_index: n,
  sku: 'TEE-RED',
  status: 'accepted',
  product_id: 'p1',
  variant_id: 'v1',
  sub_variant_id: null,
})

// One order line of 3; every statement is recorded.
function db(flags: { perishable: boolean; serialized: boolean }) {
  const calls: { sql: string; params: any[] }[] = []
  const query = vi.fn(async (sql: string, params: any[] = []): Promise<{ rows: any[] }> => {
    calls.push({ sql, params })
    if (sql.includes('FROM order_items oi')) return { rows: [{ id: 'i1', quantity: '3', ...flags }] }
    if (sql.startsWith('SELECT inventory_quantity')) return { rows: [{ inventory_quantity: '5' }] }
    return { rows: [] }
  })
  return { client: { query } as any, calls }
}

describe('releaseCancelledUnits', () => {
  beforeEach(() => vi.clearAllMocks())

  it('gives the units of a deducted order back to the stock and to the shelves', async () => {
    const { client, calls } = db({ perishable: false, serialized: false })
    const r = await releaseCancelledUnits(client, { orderId: 'o1', units: [unit(1), unit(2)], deducted: true })
    expect(r).toEqual({ restored: 2, notes: [] })
    const stock = calls.find(c => c.sql.startsWith('UPDATE product_variants SET inventory_quantity'))
    expect(stock?.params).toEqual([2, 'v1'])
    expect(vi.mocked(restoreNonPerishableShelfStock).mock.calls).toEqual([[client, 'p1', 'v1', null, 2, null, 'o1']])
  })

  it('leaves the shelves alone for tracked stock and for an order that was never deducted', async () => {
    const tracked = db({ perishable: true, serialized: false })
    const r = await releaseCancelledUnits(tracked.client, { orderId: 'o1', units: [unit(1)], deducted: true })
    expect(r.restored).toBe(0)
    expect(r.notes[0]).toMatch(/batch or serial tracked/)
    await releaseCancelledUnits(db({ perishable: false, serialized: false }).client, { orderId: 'o1', units: [unit(1)], deducted: false })
    expect(restoreNonPerishableShelfStock).not.toHaveBeenCalled()
  })
})
