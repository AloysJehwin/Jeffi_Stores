import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ withTransaction: vi.fn() }))
vi.mock('@/lib/orders/inventory', () => ({
  logStockMovement: vi.fn().mockResolvedValue(undefined),
  recomputeStockStatusForProduct: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/catalog/shelf', () => ({
  syncPerishableStock: vi.fn().mockResolvedValue(undefined),
  decrementNonPerishableShelfStock: vi.fn().mockResolvedValue(undefined),
}))

import { deductOrderStock, deductStockForLines } from '@/lib/orders/inventory-deduct'
import { logStockMovement } from '@/lib/orders/inventory'
import { decrementNonPerishableShelfStock, syncPerishableStock } from '@/lib/catalog/shelf'

// A scripted fake pg client: responses keyed by call index, default { rows: [] }.
// Also records every SQL string so we can assert ordering/content.
function makeClient(responses: Record<number, any> = {}) {
  let idx = 0
  const calls: { sql: string; params: any[] }[] = []
  const client: any = {
    calls,
    query: vi.fn().mockImplementation(async (sql: string, params: any[] = []) => {
      calls.push({ sql, params })
      const r = responses[idx] ?? { rows: [] }
      idx++
      return r
    }),
  }
  return client
}

const PLAIN = { perishable: false, serialized: false }

beforeEach(() => vi.clearAllMocks())

describe('deductOrderStock — idempotency', () => {
  it('no-ops when a sale ledger row already exists for the order', async () => {
    const client = makeClient({ 0: { rows: [{ x: 1 }] } }) // sale guard hit
    await deductOrderStock('ord-1', {}, client)
    expect(client.query).toHaveBeenCalledTimes(1) // only the guard query
    expect(logStockMovement).not.toHaveBeenCalled()
  })
})

describe('deductOrderStock — plain product', () => {
  it('decrements inventory_quantity by base qty and logs a sale', async () => {
    const client = makeClient({
      0: { rows: [] }, // sale guard: none
      1: {
        rows: [
          {
            id: 'oi1',
            product_id: 'p1',
            variant_id: null,
            sub_variant_id: null,
            product_name: 'Widget',
            variant_name: null,
            quantity: '3',
            buy_unit: null,
            warehouse_id: 'wh-2',
          },
        ],
      }, // order_items
      2: { rows: [] }, // unit row (none → plain integer)
      3: { rows: [PLAIN] }, // products flags
      4: { rows: [{ inventory_quantity: '10' }] }, // FOR UPDATE stock
      5: { rows: [] }, // UPDATE inventory
    })
    await deductOrderStock('ord-1', {}, client)
    expect(logStockMovement).toHaveBeenCalledWith(
      client,
      expect.objectContaining({
        transactionType: 'sale',
        quantityChange: -3,
        referenceId: 'ord-1',
      })
    )
    // plain product → off the shelves of the order's warehouse, no perishable sync
    expect(decrementNonPerishableShelfStock).toHaveBeenCalledWith(client, 'p1', null, null, 3, 'wh-2', 'ord-1')
    expect(syncPerishableStock).not.toHaveBeenCalled()
  })

  it('count-dimension multiplies by factor (box of 12 → 24 pieces)', async () => {
    const client = makeClient({
      0: { rows: [] },
      1: {
        rows: [
          {
            id: 'oi1',
            product_id: 'p1',
            variant_id: null,
            sub_variant_id: null,
            product_name: 'Box',
            variant_name: null,
            quantity: '2',
            buy_unit: 'box',
          },
        ],
      },
      2: { rows: [{ unit: 'box', factor: '12', dimension: 'count', qty_step: '1', min_qty: '1', max_qty: null }] },
      3: { rows: [PLAIN] },
      4: { rows: [{ inventory_quantity: '100' }] },
      5: { rows: [] },
    })
    await deductOrderStock('ord-1', {}, client)
    expect(logStockMovement).toHaveBeenCalledWith(client, expect.objectContaining({ quantityChange: -24 }))
  })

  it('throws when stock is insufficient', async () => {
    const client = makeClient({
      0: { rows: [] },
      1: {
        rows: [
          {
            id: 'oi1',
            product_id: 'p1',
            variant_id: null,
            sub_variant_id: null,
            product_name: 'Widget',
            variant_name: null,
            quantity: '9',
            buy_unit: null,
          },
        ],
      },
      2: { rows: [] },
      3: { rows: [PLAIN] },
      4: { rows: [{ inventory_quantity: '5' }] }, // only 5 available, need 9
    })
    await expect(deductOrderStock('ord-1', {}, client)).rejects.toThrow(/Insufficient stock/i)
    expect(decrementNonPerishableShelfStock).not.toHaveBeenCalled()
  })
})

describe('deductOrderStock — perishable auto-FEFO', () => {
  it('consumes across two batches in FEFO order for a fractional (metre) sale', async () => {
    // Sell 2.5 m; batch b1 has 1.0 remaining (nearest expiry), b2 has 5.0.
    const client = makeClient({
      0: { rows: [] }, // guard
      1: {
        rows: [
          {
            id: 'oi1',
            product_id: 'p1',
            variant_id: null,
            sub_variant_id: null,
            product_name: 'Cable',
            variant_name: null,
            quantity: '2.5',
            buy_unit: 'm',
          },
        ],
      },
      2: { rows: [{ unit: 'm', factor: '1', dimension: 'length', qty_step: '0.5', min_qty: '0.5', max_qty: null }] },
      3: { rows: [{ perishable: true, serialized: false }] },
      4: {
        rows: [
          { id: 'b1', quantity_remaining: '1.000' },
          { id: 'b2', quantity_remaining: '5.000' },
        ],
      }, // FEFO available list
      5: { rows: [{ quantity_remaining: '1.000' }] }, // b1 lock
      6: { rows: [{ lot_number: 'L1', expiry_date: '2026-01-01' }] }, // b1 update
      7: { rows: [{ quantity_remaining: '5.000' }] }, // b2 lock
      8: { rows: [{ lot_number: 'L2', expiry_date: '2026-06-01' }] }, // b2 update
      9: { rows: [] }, // UPDATE order_items batch_id
    })
    await deductOrderStock('ord-1', {}, client)
    // Two batch deductions: 1.0 from b1, 1.5 from b2
    expect(logStockMovement).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ batchId: 'b1', quantityChange: -1 })
    )
    expect(logStockMovement).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ batchId: 'b2', quantityChange: -1.5 })
    )
    // order_item tagged with first (nearest-expiry) batch
    const tag = client.calls.find((c: any) => /UPDATE order_items SET batch_id/.test(c.sql))
    expect(tag.params).toEqual(['b1', 'oi1'])
    expect(syncPerishableStock).toHaveBeenCalledWith(client, 'p1', null, null)
  })

  it('throws when batches cannot cover the quantity', async () => {
    const client = makeClient({
      0: { rows: [] },
      1: {
        rows: [
          {
            id: 'oi1',
            product_id: 'p1',
            variant_id: null,
            sub_variant_id: null,
            product_name: 'Cable',
            variant_name: null,
            quantity: '10',
            buy_unit: 'm',
          },
        ],
      },
      2: { rows: [{ unit: 'm', factor: '1', dimension: 'length', qty_step: '0.5', min_qty: '0.5', max_qty: null }] },
      3: { rows: [{ perishable: true, serialized: false }] },
      4: { rows: [{ id: 'b1', quantity_remaining: '2.000' }] }, // only 2 available, need 10
    })
    await expect(deductOrderStock('ord-1', {}, client)).rejects.toThrow(/Insufficient batch stock/i)
  })
})

describe('deductOrderStock — serialized (1 serial per qty_step of base qty)', () => {
  it('marks N serials sold where N = round(baseQty / qty_step)', async () => {
    // 3 m with factor 1 (length), qty_step 0.5 → 3 / 0.5 = 6 serials.
    const client = makeClient({
      0: { rows: [] }, // guard
      1: {
        rows: [
          {
            id: 'oi1',
            product_id: 'p1',
            variant_id: null,
            sub_variant_id: null,
            product_name: 'Small wire',
            variant_name: null,
            quantity: '3',
            buy_unit: 'm',
          },
        ],
      },
      2: { rows: [{ unit: 'm', factor: '1', dimension: 'length', qty_step: '0.5', min_qty: '0.5', max_qty: null }] },
      3: { rows: [{ perishable: false, serialized: true }] },
      4: {
        rows: [
          { id: 's1', serial_number: 'SN-1', batch_id: 'b1' },
          { id: 's2', serial_number: 'SN-2', batch_id: 'b1' },
          { id: 's3', serial_number: 'SN-3', batch_id: 'b1' },
          { id: 's4', serial_number: 'SN-4', batch_id: 'b1' },
          { id: 's5', serial_number: 'SN-5', batch_id: 'b1' },
          { id: 's6', serial_number: 'SN-6', batch_id: 'b1' },
        ],
      }, // FEFO serial pick, LIMIT 6
      5: { rows: [] },
      6: { rows: [{ lot_number: 'L1', expiry_date: null }] },
      7: { rows: [] },
      8: { rows: [{ lot_number: 'L1', expiry_date: null }] },
      9: { rows: [] },
      10: { rows: [{ lot_number: 'L1', expiry_date: null }] },
      11: { rows: [] },
      12: { rows: [{ lot_number: 'L1', expiry_date: null }] },
      13: { rows: [] },
      14: { rows: [{ lot_number: 'L1', expiry_date: null }] },
      15: { rows: [] },
      16: { rows: [{ lot_number: 'L1', expiry_date: null }] },
      17: { rows: [] }, // UPDATE order_items batch_id
    })
    await deductOrderStock('ord-1', {}, client)
    // Each serial covers qty_step (0.5) of BASE quantity, so the ledger and the batch
    // move by 0.5 per serial — 6 x 0.5 = the 3 m actually sold. Logging -1 per serial
    // would have consumed 6 m of stock for a 3 m order.
    expect(logStockMovement).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ serialNumber: 'SN-1', quantityChange: -0.5 })
    )
    expect(logStockMovement).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ serialNumber: 'SN-6', quantityChange: -0.5 })
    )
    // exactly 6 serials sold (3 m / 0.5 qty_step), not 3 base units
    const sold = client.calls.filter((c: any) => /UPDATE product_serials SET status = 'sold'/.test(c.sql))
    expect(sold).toHaveLength(6)
    // and the batch decrements by the base amount, summing to 3 m
    const batchUpdates = client.calls.filter((c: any) => /UPDATE product_batches SET quantity_remaining/.test(c.sql))
    expect(batchUpdates).toHaveLength(6)
    expect(batchUpdates.reduce((s: number, c: any) => s + Number(c.params[1]), 0)).toBeCloseTo(3, 6)
  })

  it('throws when not enough in-stock serials', async () => {
    const client = makeClient({
      0: { rows: [] },
      1: {
        rows: [
          {
            id: 'oi1',
            product_id: 'p1',
            variant_id: null,
            sub_variant_id: null,
            product_name: 'Small wire',
            variant_name: null,
            quantity: '3',
            buy_unit: 'm',
          },
        ],
      },
      2: { rows: [{ unit: 'm', factor: '1', dimension: 'length', qty_step: '0.5', min_qty: '0.5', max_qty: null }] },
      3: { rows: [{ perishable: false, serialized: true }] },
      4: { rows: [{ id: 's1', serial_number: 'SN-1', batch_id: 'b1' }] }, // only 1, need 6
    })
    await expect(deductOrderStock('ord-1', {}, client)).rejects.toThrow(/Not enough serial units/i)
  })
})

describe('deductStockForLines — explicit line items (cash-sale / invoice-edit)', () => {
  it('deducts a plain line without reading order_items, keyed on referenceId', async () => {
    // No initial idempotency guard query and no order_items SELECT — lines are given.
    const client = makeClient({
      0: { rows: [] }, // unit row (none → plain)
      1: { rows: [PLAIN] }, // products flags
      2: { rows: [{ inventory_quantity: '10' }] }, // FOR UPDATE stock
      3: { rows: [] }, // UPDATE inventory
    })
    await deductStockForLines(client, 'sale-99', [{ id: 'ln1', product_id: 'p1', quantity: 2, buy_unit: null }])
    expect(logStockMovement).toHaveBeenCalledWith(
      client,
      expect.objectContaining({
        transactionType: 'sale',
        quantityChange: -2,
        referenceId: 'sale-99',
      })
    )
  })

  it('respects manual serial assignments matched by line.id', async () => {
    const client = makeClient({
      0: { rows: [{ unit: 'pc', factor: '1', dimension: 'count', qty_step: '1', min_qty: '1', max_qty: null }] },
      1: { rows: [{ perishable: false, serialized: true }] },
      2: { rows: [{ id: 's1', batch_id: null }] }, // manual serial lookup (in_stock)
      3: { rows: [] }, // UPDATE serial sold
      4: { rows: [] }, // UPDATE order_items batch_id (skipped: batch null) — extra safe
    })
    await deductStockForLines(client, 'sale-1', [{ id: 'ln1', product_id: 'p1', quantity: 1, buy_unit: 'pc' }], {
      serialAssignments: [{ order_item_id: 'ln1', serial_number: 'SN-9' }],
      requireSerialAssignments: true,
    })
    expect(logStockMovement).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ serialNumber: 'SN-9', quantityChange: -1 })
    )
  })

  it('throws when requireSerialAssignments and serials missing', async () => {
    const client = makeClient({
      0: { rows: [{ unit: 'pc', factor: '1', dimension: 'count', qty_step: '1', min_qty: '1', max_qty: null }] },
      1: { rows: [{ perishable: false, serialized: true }] },
    })
    await expect(
      deductStockForLines(client, 'sale-1', [{ id: 'ln1', product_id: 'p1', quantity: 2, buy_unit: 'pc' }], {
        requireSerialAssignments: true,
      })
    ).rejects.toThrow(/expected 2 serial number\(s\).*got 0/i)
  })

  it('rejects MORE serials than the qty_step count allows', async () => {
    // qty_step 10 over 100 base units = 10 serials; 12 must not pass silently.
    const client = makeClient({
      0: { rows: [{ unit: 'm', factor: '1', dimension: 'length', qty_step: '10', min_qty: '10', max_qty: null }] },
      1: { rows: [{ perishable: false, serialized: true }] },
    })
    await expect(
      deductStockForLines(client, 'sale-1', [{ id: 'ln1', product_id: 'p1', quantity: 100, buy_unit: 'm' }], {
        requireSerialAssignments: true,
        serialAssignments: Array.from({ length: 12 }, (_, i) => ({ order_item_id: 'ln1', serial_number: `S${i}` })),
      })
    ).rejects.toThrow(/expected 10 serial number\(s\).*got 12/i)
  })
})

describe('deductOrderStock — manual assignments (admin picker popup)', () => {
  it('respects explicit batch assignments instead of auto-FEFO', async () => {
    const client = makeClient({
      0: { rows: [] },
      1: {
        rows: [
          {
            id: 'oi1',
            product_id: 'p1',
            variant_id: null,
            sub_variant_id: null,
            product_name: 'Cable',
            variant_name: null,
            quantity: '3',
            buy_unit: 'm',
          },
        ],
      },
      2: { rows: [{ unit: 'm', factor: '1', dimension: 'length', qty_step: '1', min_qty: '1', max_qty: null }] },
      3: { rows: [{ perishable: true, serialized: false }] },
      // NO auto-FEFO list query — manual plan used. Next is the batch lock:
      4: { rows: [{ quantity_remaining: '5.000' }] }, // manual batch lock
      5: { rows: [{ lot_number: 'LX', expiry_date: '2026-03-01' }] }, // manual batch update
      6: { rows: [] }, // UPDATE order_items batch_id
    })
    await deductOrderStock('ord-1', { batchAssignments: [{ order_item_id: 'oi1', batch_id: 'bX', qty: 3 }] }, client)
    expect(logStockMovement).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ batchId: 'bX', quantityChange: -3 })
    )
    // No auto-FEFO SELECT of the available batch list
    const fefo = client.calls.find((c: any) => /quantity_remaining > 0/.test(c.sql))
    expect(fefo).toBeUndefined()
  })
})

describe('deductOrderStock — expired lots are never auto-picked', () => {
  const UNIT = { rows: [{ unit: 'pcs', factor: '1', dimension: 'count', qty_step: '1', min_qty: '1', max_qty: null }] }

  it('excludes expired batches from the FEFO plan', async () => {
    const client = makeClient({
      0: { rows: [] },
      1: {
        rows: [
          {
            id: 'oi1',
            product_id: 'p1',
            variant_id: null,
            sub_variant_id: null,
            product_name: 'Milk',
            variant_name: null,
            quantity: '2',
            buy_unit: 'pcs',
          },
        ],
      },
      2: UNIT,
      3: { rows: [{ perishable: true, serialized: false }] },
      4: { rows: [{ id: 'b1', quantity_remaining: '5.000' }] },
      5: { rows: [{ quantity_remaining: '5.000' }] },
      6: { rows: [{ lot_number: 'L1', expiry_date: '2027-01-01' }] },
    })
    await deductOrderStock('ord-1', {}, client)
    const fefo = client.calls.find((c: any) => /quantity_remaining > 0/.test(c.sql))
    expect(fefo.sql).toMatch(/expiry_date IS NULL OR expiry_date >= CURRENT_DATE/)
  })

  it('excludes serials that sit in expired batches when auto-picking', async () => {
    const client = makeClient({
      0: { rows: [] },
      1: {
        rows: [
          {
            id: 'oi1',
            product_id: 'p1',
            variant_id: null,
            sub_variant_id: null,
            product_name: 'Drill',
            variant_name: null,
            quantity: '1',
            buy_unit: 'pcs',
          },
        ],
      },
      2: UNIT,
      3: { rows: [{ perishable: false, serialized: true }] },
      4: { rows: [{ id: 's1', serial_number: 'SN-1', batch_id: 'b1' }] },
      5: { rows: [] },
      6: { rows: [{ lot_number: 'L1', expiry_date: null }] },
    })
    await deductOrderStock('ord-1', {}, client)
    const pick = client.calls.find((c: any) => /FROM product_serials ps/.test(c.sql))
    expect(pick.sql).toMatch(/pb\.expiry_date IS NULL OR pb\.expiry_date >= CURRENT_DATE/)
  })
})
