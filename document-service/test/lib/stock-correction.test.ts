import { describe, it, expect, vi, beforeEach } from 'vitest'

// The document service's copy of the stock correction, on a client answering by the shape of its statements. The booking
// itself runs on a database for both copies: infra/shared/store-core/integration-tests/api-db/stock-correction.test.ts.

const flags = vi.hoisted(() => ({ inventoryValidationEnabled: true }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: vi.fn(async () => ({ ...flags })) }))
vi.mock('@/lib/orders/inventory', () => ({ logStockMovement: vi.fn(), recomputeStockStatusForProduct: vi.fn() }))
vi.mock('@/lib/catalog/shelf', () => ({ restoreNonPerishableShelfStock: vi.fn(), syncPerishableStock: vi.fn() }))
vi.mock('@/lib/orders/inventory-deduct', async orig => ({
  ...(await orig<typeof import('../../src/lib/inventory-deduct')>()),
  // A line's pieces: quantity × its unit's factor; a line without one counts as pieces only where the sale did.
  resolveLineUnit: vi.fn(async (_c: unknown, r: any, o: { defaultUnitFallback: boolean }) => ({
    baseQty: Number(r.quantity) * (r.sold_unit_factor != null ? Number(r.sold_unit_factor) : o.defaultUnitFallback ? 1 : 0),
  })),
  deductStockForLines: vi.fn(),
}))

import { bookStockCorrection, CORRECTION, piecesOnLines, stockCorrectionRefusal } from '../../src/lib/stock-correction'
import { restoreTrackedLine, type RestoreSkip } from '../../src/lib/order-stock'
import { deductStockForLines, InsufficientStockError, resolveLineUnit } from '../../src/lib/inventory-deduct'
import { logStockMovement, recomputeStockStatusForProduct } from '../../src/lib/inventory'
import { restoreNonPerishableShelfStock, syncPerishableStock } from '../../src/lib/shelf'

type Line = { product_id: string; variant_id?: string | null; sub_variant_id?: string | null; quantity: number; sold_unit_factor?: number | null; warehouse_id?: string | null }
type Sale = { id: string; batch_id: string | null; quantity_change: string; serial_number?: string | null; lot_number?: string | null; expiry_date?: string | null }

// An order whose lines change between two reads; what its ledger has out; the products' kinds; the sale's movements.
function store(o: {
  order?: { source: string; warehouse_id: string | null } | null
  lines: Line[]
  out?: Record<string, number>
  kinds?: Record<string, { perishable?: boolean; serialized?: boolean }>
  sales?: Record<string, Sale[]>
  returns?: Record<string, { quantity_change: string; serial_number: string | null }[]>
  batches?: Record<string, string>
  leaf?: boolean
}) {
  const state = { lines: o.lines }
  const query = vi.fn(async (sql: string, p: any[] = []) => {
    const rows = (r: any[]) => ({ rows: r, rowCount: r.length })
    if (sql.includes('SELECT o.source, o.warehouse_id FROM orders o')) return rows(o.order === null ? [] : [o.order ?? { source: 'offline', warehouse_id: 'wh-1' }])
    if (sql.includes('FROM order_items WHERE order_id = $1 AND is_digital = FALSE'))
      return rows(state.lines.map(l => ({ variant_id: null, sub_variant_id: null, product_name: `Name ${l.product_id}`, variant_name: null, ...l })))
    if (sql.includes('AS out FROM inventory_transactions'))
      return rows(Object.entries(o.out ?? {}).map(([k, out]) => {
        const [product_id, variant_id, sub_variant_id] = k.split(':')
        return { product_id, variant_id: variant_id || null, sub_variant_id: sub_variant_id || null, out: String(out) }
      }))
    if (sql.includes('SELECT perishable, serialized FROM products')) return rows([o.kinds?.[p[0]] ?? {}])
    if (/SELECT inventory_quantity FROM \w+ WHERE id = \$1 FOR UPDATE/.test(sql)) return rows([{ inventory_quantity: '7' }])
    if (sql.includes("transaction_type = 'sale' AND product_id")) return rows(o.sales?.[p[0]] ?? [])
    if (sql.includes("transaction_type = 'return' AND product_id")) return rows(o.returns?.[p[0]] ?? [])
    if (sql.includes('AS is_leaf')) return rows([{ is_leaf: o.leaf ?? true }])
    if (sql.includes('SELECT quantity_remaining FROM product_batches')) return rows(o.batches?.[p[0]] ? [{ quantity_remaining: o.batches[p[0]] }] : [])
    if (sql.includes('SELECT location_id FROM (')) return rows([{ location_id: 'loc-1' }])
    if (sql.includes('INSERT INTO product_batches')) return rows([{ id: 'b-new' }])
    return rows([])
  })
  const client = { query } as any
  const sqls = (part: string) => query.mock.calls.filter(c => String(c[0]).includes(part)).map(c => c[1])
  return { client, state, sqls }
}

beforeEach(() => {
  vi.clearAllMocks()
  flags.inventoryValidationEnabled = true
})

describe('piecesOnLines', () => {
  it('counts what the physical lines hold per product, option and sub-option, as the sale counted them', async () => {
    const { client } = store({
      lines: [
        { product_id: 'p1', quantity: 2, sold_unit_factor: 10 },
        { product_id: 'p1', quantity: 1, sold_unit_factor: 10 },
        { product_id: 'p2', variant_id: 'v2', quantity: 3, sold_unit_factor: null },
        { product_id: 'p3', sub_variant_id: 's3', quantity: 1, sold_unit_factor: 5, warehouse_id: 'wh-9' },
      ],
    })
    const held = await piecesOnLines(client, 'ord-1')
    expect([...held!.entries()]).toEqual([
      ['p1::', { product_id: 'p1', variant_id: null, sub_variant_id: null, product_name: 'Name p1', variant_name: null, warehouse_id: 'wh-1', pieces: 30 }],
      ['p2:v2:', { product_id: 'p2', variant_id: 'v2', sub_variant_id: null, product_name: 'Name p2', variant_name: null, warehouse_id: 'wh-1', pieces: 3 }],
      ['p3::s3', { product_id: 'p3', variant_id: null, sub_variant_id: 's3', product_name: 'Name p3', variant_name: null, warehouse_id: 'wh-9', pieces: 5 }],
    ])
    expect(vi.mocked(resolveLineUnit).mock.calls[0][2]).toEqual({ defaultUnitFallback: true })
  })

  it("is null for an order whose goods were never taken or went back with it; an online order's lines keep their own unit", async () => {
    expect(await piecesOnLines(store({ order: null, lines: [] }).client, 'ord-1')).toBeNull()
    const online = store({ order: { source: 'online', warehouse_id: null }, lines: [{ product_id: 'p1', quantity: 2, sold_unit_factor: null }] })
    expect((await piecesOnLines(online.client, 'ord-1'))!.get('p1::')).toMatchObject({ pieces: 0, warehouse_id: null })
    expect(vi.mocked(resolveLineUnit).mock.calls[0][2]).toEqual({ defaultUnitFallback: false })
  })
})

describe('bookStockCorrection', () => {
  it('books nothing for goods never taken, for lines that did not change, or with the stock switched off', async () => {
    const none = store({ lines: [] })
    await bookStockCorrection(none.client, 'ord-1', null)
    expect(none.client.query).not.toHaveBeenCalled()

    const same = store({ lines: [{ product_id: 'p1', quantity: 3, sold_unit_factor: 10 }], out: { 'p1::': 30 } })
    await bookStockCorrection(same.client, 'ord-1', await piecesOnLines(same.client, 'ord-1'))
    expect(same.sqls('UPDATE')).toEqual([])

    flags.inventoryValidationEnabled = false
    const off = store({ lines: [{ product_id: 'p1', quantity: 3, sold_unit_factor: 10 }], out: { 'p1::': 30 } })
    const held = await piecesOnLines(off.client, 'ord-1')
    off.state.lines = [{ product_id: 'p1', quantity: 5, sold_unit_factor: 10 }]
    await bookStockCorrection(off.client, 'ord-1', held)
    expect(deductStockForLines).not.toHaveBeenCalled()
    expect(off.sqls('UPDATE')).toEqual([])
  })

  it('takes more as the sale takes them, serial goods first, gives fewer back where they came from, and notes it a correction', async () => {
    const { client, state, sqls } = store({
      lines: [
        { product_id: 'p1', quantity: 3, sold_unit_factor: 10 },
        { product_id: 'p2', variant_id: 'v2', quantity: 1, sold_unit_factor: 10 },
        { product_id: 'p3', sub_variant_id: 's3', quantity: 5, sold_unit_factor: 1 },
        { product_id: 'p4', sub_variant_id: 's4', quantity: 4, sold_unit_factor: 1 },
        { product_id: 'p5', quantity: 2, sold_unit_factor: 1 },
        { product_id: 't1', quantity: 4, sold_unit_factor: 1 },
      ],
      out: { 'p1::': 30, 'p2:v2:': 10, 'p3::s3': 5, 'p4::s4': 4, 'p5::': 2, 't1::': 4 },
      kinds: { p5: { serialized: true }, t1: { perishable: true } },
      sales: { t1: [{ id: 'm1', batch_id: 'b1', quantity_change: '-2', lot_number: 'L1' }, { id: 'm2', batch_id: null, quantity_change: '-2', lot_number: 'L2' }] },
      batches: { b1: '2' },
    })
    const held = await piecesOnLines(client, 'ord-1')
    state.lines = [
      { product_id: 'p1', quantity: 2, sold_unit_factor: 10 },
      { product_id: 'p3', sub_variant_id: 's3', quantity: 8, sold_unit_factor: 1 },
      { product_id: 'p4', sub_variant_id: 's4', quantity: 1, sold_unit_factor: 1 },
      { product_id: 'p5', quantity: 3, sold_unit_factor: 1 },
      { product_id: 't1', quantity: 1, sold_unit_factor: 1 },
      { product_id: 'p6', quantity: 5, sold_unit_factor: 1 },
    ]
    await bookStockCorrection(client, 'ord-1', held)

    const taken = vi.mocked(deductStockForLines).mock.calls.map(c => [c[2][0].product_id, c[2][0].quantity, c[2][0].id, c[3]])
    const NO_LINE = '00000000-0000-0000-0000-000000000000'
    expect(taken).toEqual([
      ['p5', 1, NO_LINE, { requireSerialAssignments: true }],
      ['p3', 3, NO_LINE, { requireSerialAssignments: true }],
      ['p6', 5, NO_LINE, { requireSerialAssignments: true }],
    ])
    // Plain goods back to the table of their grain: a product, an option, a sub-option.
    expect(sqls('SET inventory_quantity = inventory_quantity + $1')).toEqual([[10, 'p1'], [10, 'v2'], [3, 's4']])
    expect(vi.mocked(logStockMovement).mock.calls.map(c => [c[1].productId, c[1].transactionType, c[1].quantityChange, c[1].currentStock])).toEqual([
      ['p1', 'return', 10, 7],
      ['p2', 'return', 10, 7],
      ['p4', 'return', 3, 7],
      ['t1', 'return', 2, 2],
      ['t1', 'return', 1, 0],
    ])
    expect(vi.mocked(restoreNonPerishableShelfStock).mock.calls[0]).toEqual([client, 'p1', null, null, 10, 'wh-1', 'ord-1'])
    // Batch goods back to their batch; one the sale emptied is made again where the grain was kept.
    expect(sqls('UPDATE product_batches SET quantity_remaining = quantity_remaining + $1')).toEqual([[2, 'b1']])
    expect(sqls('INSERT INTO product_batches')[0].slice(3, 8)).toEqual(['L2', undefined, 1, 'loc-1', 'Recreated on return of ord-1'])
    expect(syncPerishableStock).toHaveBeenCalledWith(client, 't1', null, null)
    expect(vi.mocked(recomputeStockStatusForProduct).mock.calls.map(c => c[1])).toEqual(['p1', 'p2', 'p4', 't1'])
    expect(sqls('SET notes = $2')).toEqual([['ord-1', CORRECTION]])
  })

  it('never gives back more than the ledger still has out, nor takes out what the lines already hold', async () => {
    const { client, state, sqls } = store({
      lines: [{ product_id: 'p1', quantity: 30, sold_unit_factor: 1 }, { product_id: 'p2', quantity: 10, sold_unit_factor: 1 }],
      out: { 'p1::': 15, 'p2::': 20 },
    })
    const held = await piecesOnLines(client, 'ord-1')
    state.lines = [{ product_id: 'p1', quantity: 10, sold_unit_factor: 1 }, { product_id: 'p2', quantity: 20, sold_unit_factor: 1 }]
    await bookStockCorrection(client, 'ord-1', held)
    expect(sqls('SET inventory_quantity = inventory_quantity + $1')).toEqual([[5, 'p1']])
    expect(deductStockForLines).not.toHaveBeenCalled()
  })

  it("puts serials given back in stock where their grain still holds stock, past those already back", async () => {
    const { client, state, sqls } = store({
      lines: [{ product_id: 's1', quantity: 3, sold_unit_factor: 1 }],
      out: { 's1::': 2 },
      kinds: { s1: { serialized: true } },
      sales: {
        s1: [
          { id: 'm1', batch_id: 'b9', quantity_change: '-1', serial_number: 'SN1' },
          { id: 'm2', batch_id: 'b9', quantity_change: '-1', serial_number: 'SN2' },
          { id: 'm3', batch_id: 'b9', quantity_change: '-1', serial_number: 'SN3' },
        ],
      },
      returns: { s1: [{ quantity_change: '1', serial_number: 'SN1' }] },
    })
    const held = await piecesOnLines(client, 'ord-1')
    state.lines = [{ product_id: 's1', quantity: 0, sold_unit_factor: 1 }]
    await bookStockCorrection(client, 'ord-1', held)
    expect(sqls("SET status = 'in_stock'")).toEqual([['ord-1', ['SN2', 'SN3']]])
    expect(sqls("SET status = 'returned'")).toEqual([['ord-1', ['SN2', 'SN3']]])
    expect(sqls('UPDATE product_serials SET batch_id = $1')).toEqual([['b-new', 'ord-1', ['SN2', 'SN3']]])
    expect(vi.mocked(logStockMovement).mock.calls.map(c => c[1].serialNumber)).toEqual(['SN2', 'SN3'])
  })
})

describe('restoreTrackedLine', () => {
  it('is false without a sale to reverse, and restocks nothing at a grain that no longer holds stock', async () => {
    const skipped: RestoreSkip[] = []
    expect(await restoreTrackedLine(store({ lines: [] }).client, 'ord-1', 'p1', null, null, skipped)).toBe(false)
    const gone = store({ lines: [], sales: { p1: [{ id: 'm1', batch_id: 'b1', quantity_change: '-2' }] }, leaf: false })
    expect(await restoreTrackedLine(gone.client, 'ord-1', 'p1', 'v1', null, skipped)).toBe(true)
    expect(skipped).toEqual([{ product_id: 'p1', variant_id: 'v1', sub_variant_id: null, reason: 'grain no longer holds stock; units were not restocked' }])
    expect(gone.sqls('product_batches')).toEqual([])
  })

  it('skips what an earlier give-back already put back, and stops at what is wanted', async () => {
    const { client, sqls } = store({
      lines: [],
      sales: { p1: [{ id: 'm1', batch_id: 'b1', quantity_change: '-3' }, { id: 'm2', batch_id: 'b2', quantity_change: '-4' }] },
      returns: { p1: [{ quantity_change: '2', serial_number: null }] },
      batches: { b1: '0', b2: '1' },
    })
    expect(await restoreTrackedLine(client, 'ord-1', 'p1', null, null, [], 3)).toBe(true)
    expect(sqls('UPDATE product_batches SET quantity_remaining = quantity_remaining + $1')).toEqual([[1, 'b1'], [2, 'b2']])

    const all = store({ lines: [], sales: { p1: [{ id: 'm1', batch_id: 'b1', quantity_change: '-2' }] }, returns: { p1: [{ quantity_change: '2', serial_number: null }] } })
    expect(await restoreTrackedLine(all.client, 'ord-1', 'p1', null, null, [])).toBe(true)
    expect(all.sqls('AS is_leaf')).toEqual([])
  })
})

describe('stockCorrectionRefusal', () => {
  it("answers staff in the sale's words when the stock refused, and nothing for any other error", () => {
    expect(stockCorrectionRefusal(new InsufficientStockError('Insufficient stock for "Drill" — available: 1, required: 2', 'Sorry'))).toEqual({
      error: 'Insufficient stock for "Drill" — available: 1, required: 2',
      code: 'OUT_OF_STOCK',
    })
    const serial = 'Serial numbers for "Drill" — expected 2 serial number(s), got 0'
    expect(stockCorrectionRefusal(new Error(serial))).toEqual({ error: serial })
    expect(stockCorrectionRefusal(new Error('db down'))).toBeNull()
    expect(stockCorrectionRefusal('nope')).toBeNull()
  })
})
