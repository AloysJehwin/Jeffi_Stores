import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'fs'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
  queryOne: vi.fn().mockResolvedValue(null),
  queryMany: vi.fn().mockResolvedValue([]),
  getClient: vi.fn(),
  withTransaction: vi.fn(),
}))

vi.mock('@/lib/orders/inventory', () => ({
  recomputeStockStatusForProduct: vi.fn().mockResolvedValue(undefined),
}))

import {
  listWarehouses,
  getWarehouse,
  listLocations,
  getOrCreateOpenShelf,
  getLocation,
  createLocation,
  updateLocation,
  deleteLocation,
  deleteRack,
  deleteEmptyStock,
  getStockAtLocation,
  getBatchesAtLocation,
  getStockForProduct,
  syncCentralInventory,
  syncPerishableStock,
  adjustStock,
  moveStock,
  decrementNonPerishableShelfStock,
  upsertShelfStock,
} from '@/lib/catalog/shelf'
import { query, queryOne, queryMany, getClient, withTransaction } from '@/lib/shared/db'
import { recomputeStockStatusForProduct } from '@/lib/orders/inventory'

beforeEach(() => {
  vi.mocked(query).mockReset().mockResolvedValue({ rows: [], rowCount: 0 } as any)
  vi.mocked(queryOne).mockReset().mockResolvedValue(null as any)
  vi.mocked(queryMany).mockReset().mockResolvedValue([] as any)
  vi.mocked(getClient).mockReset()
  vi.mocked(withTransaction).mockReset()
  vi.mocked(recomputeStockStatusForProduct).mockReset().mockResolvedValue(undefined as any)
})

// Transaction client whose query() is routed by SQL substring/regex, optionally
// narrowed by a params predicate (two textually-identical queries, different args).
function makeTxClient(
  routes: Array<{ match: RegExp | string; rows?: any[]; when?: (params: any[]) => boolean }> = []
) {
  const calls: { sql: string; params: any[] }[] = []
  const query = vi.fn(async (sql: string, params: any[] = []) => {
    calls.push({ sql, params })
    for (const r of routes) {
      const hit = typeof r.match === 'string' ? sql.includes(r.match) : r.match.test(sql)
      if (hit && (!r.when || r.when(params))) return { rows: r.rows ?? [] }
    }
    return { rows: [] }
  })
  const release = vi.fn()
  return { client: { query, release } as any, calls, release }
}

describe('warehouse reads', () => {
  it('listWarehouses selects ordered by name, with the code lock', async () => {
    vi.mocked(queryMany).mockResolvedValue([{ id: 'w1' }] as any)
    expect(await listWarehouses()).toEqual([{ id: 'w1' }])
    const sql = String(vi.mocked(queryMany).mock.calls[0][0])
    expect(sql).toMatch(/FROM warehouses w ORDER BY w\.name ASC/)
    expect(sql).toMatch(/AS code_locked/)
  })

  it('getWarehouse passes the id', async () => {
    vi.mocked(queryOne).mockResolvedValue({ id: 'w1' } as any)
    expect(await getWarehouse('w1')).toEqual({ id: 'w1' })
    expect(vi.mocked(queryOne).mock.calls[0][1]).toEqual(['w1'])
  })
})

describe('listLocations', () => {
  it('adds a WHERE + param when scoped to a warehouse', async () => {
    await listLocations('w1')
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(String(sql)).toContain('WHERE sl.warehouse_id = $1')
    expect(params).toEqual(['w1'])
  })

  it('omits the WHERE when unscoped', async () => {
    await listLocations()
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(String(sql)).not.toContain('WHERE sl.warehouse_id')
    expect(params).toEqual([])
  })
})

describe('getOrCreateOpenShelf', () => {
  it('returns the existing open shelf id', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: 'loc-1' } as any)
    expect(await getOrCreateOpenShelf('w1', 'RPR')).toBe('loc-1')
    expect(vi.mocked(queryOne)).toHaveBeenCalledTimes(1)
  })

  it('creates one when missing, naming it <code>-OPEN', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null as any).mockResolvedValueOnce({ id: 'loc-new' } as any)
    expect(await getOrCreateOpenShelf('w1', 'RPR')).toBe('loc-new')
    expect(vi.mocked(queryOne).mock.calls[1][1]).toEqual(['w1', 'RPR-OPEN'])
  })
})

describe('createLocation', () => {
  it('throws when the warehouse does not exist', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null as any)
    await expect(createLocation('w1', 'a', 'r', 's')).rejects.toThrow('Warehouse not found')
  })

  it('uppercases aisle/shelf and builds the display code', async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ code: 'RPR' } as any)
      .mockResolvedValueOnce({ id: 'loc-1' } as any)
    await createLocation('w1', 'a1', 'r1', 's1', 'b1', 'note')
    const params = vi.mocked(queryOne).mock.calls[1][1] as any[]
    // warehouseId, aisle↑, rack(as-is), shelf↑, bin, display, notes
    expect(params[1]).toBe('A1')
    expect(params[2]).toBe('r1')
    expect(params[3]).toBe('S1')
    expect(params[4]).toBe('b1')
    expect(params[5]).toBe('RPR-A1-r1-S1-b1')
    expect(params[6]).toBe('note')
  })

  it('throws when the insert returns nothing', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ code: 'RPR' } as any).mockResolvedValueOnce(null as any)
    await expect(createLocation('w1', 'a', 'r', 's')).rejects.toThrow('Insert failed')
  })
})

describe('updateLocation', () => {
  const current = {
    id: 'loc-1',
    warehouse_code: 'RPR',
    aisle_code: 'A1',
    rack_code: 'R1',
    shelf_code: 'S1',
    bin_code: 'B1',
  }

  it('throws when the location is missing', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null as any) // getLocation
    await expect(updateLocation('loc-1', { notes: 'x' })).rejects.toThrow('Location not found')
  })

  it('recomputes display code from merged fields and writes notes/is_active when present', async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce(current as any) // getLocation
      .mockResolvedValueOnce({ id: 'loc-1' } as any) // UPDATE
    await updateLocation('loc-1', { aisle_code: 'a2', notes: 'n', is_active: false })
    const [sql, params] = vi.mocked(queryOne).mock.calls[1]
    expect(String(sql)).toContain('UPDATE shelf_locations SET')
    // aisle↑, rack, shelf↑, bin, display, notes, is_active, id
    expect(params).toEqual(['A2', 'R1', 'S1', 'B1', 'RPR-A2-R1-S1-B1', 'n', false, 'loc-1'])
  })

  it('clears bin_code when passed explicitly as null', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(current as any).mockResolvedValueOnce({ id: 'loc-1' } as any)
    await updateLocation('loc-1', { bin_code: null })
    const params = vi.mocked(queryOne).mock.calls[1][1] as any[]
    expect(params[3]).toBeNull()
    expect(params[4]).toBe('RPR-A1-R1-S1') // no bin segment
  })

  it('throws when the UPDATE returns nothing', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(current as any).mockResolvedValueOnce(null as any)
    await expect(updateLocation('loc-1', { notes: 'x' })).rejects.toThrow('Location not found')
  })
})

// A transaction client answering by SQL: `holds` for the stock check, `tracked` for the batch lines found, `row` for
// the shelf row locked by deleteEmptyStock.
function txClient(o: { holds?: boolean; tracked?: any[]; row?: any } = {}) {
  const c = {
    query: vi.fn(async (sql: string, _p?: any[]) => {
      if (sql.includes('AS holds')) return { rows: [{ holds: !!o.holds }] }
      if (sql.includes('SELECT DISTINCT ss.product_id')) return { rows: o.tracked ?? [] }
      if (sql.includes('FOR UPDATE OF ss')) return { rows: o.row ? [o.row] : [] }
      if (sql.includes('AS total')) return { rows: [{ total: '0' }] }
      return { rows: [], rowCount: 1 }
    }),
  }
  vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(c))
  return c
}
const sqlOf = (c: { query: any }): string[] => c.query.mock.calls.map(([sql]: any[]) => String(sql))

describe('deleteLocation', () => {
  it('blocks when stock assigned', async () => {
    const c = txClient({ holds: true })
    await expect(deleteLocation('loc-1')).rejects.toThrow('Cannot delete location with stock assigned')
    expect(sqlOf(c).some(q => q.includes('DELETE'))).toBe(false)
  })
  it('counts every row above 0 as stock, a batch product\'s whose batch is missing too, and batches with units left', async () => {
    const c = txClient()
    await deleteLocation('loc-1')
    const holds = sqlOf(c).find(q => q.includes('AS holds'))!
    expect(holds).toContain('ss.quantity > 0')
    expect(holds).not.toContain('perishable')
    expect(holds).toContain('pb.quantity_remaining > 0')
  })
  it('deletes when empty, and rebuilds the shelves of batch products from their batches', async () => {
    const c = txClient({ tracked: [{ product_id: 'p1', variant_id: null, sub_variant_id: null }] })
    await deleteLocation('loc-1')
    const sqls = sqlOf(c)
    const del = sqls.findIndex(q => q.includes('DELETE FROM shelf_locations WHERE id = ANY($1::uuid[])'))
    expect(del).toBeGreaterThan(-1)
    expect(sqls.slice(del + 1).some(q => q.includes('product_batches'))).toBe(true)
  })
})

describe('deleteRack', () => {
  it('finds nothing to delete and touches nothing', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([] as any)
    expect(await deleteRack('w1', 'A', '1')).toBe(0)
    expect(withTransaction).not.toHaveBeenCalled()
  })
  it('deletes every shelf of the rack, never the open shelf', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([{ id: 'l1' }, { id: 'l2' }] as any)
    const c = txClient()
    expect(await deleteRack('w1', 'A', '1')).toBe(2)
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(String(sql)).toContain("NOT (sl.aisle_code = 'OPEN' AND sl.rack_code = 'SHELF'")
    expect(params).toEqual(['w1', 'A', '1'])
    expect(c.query).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM shelf_locations'), [['l1', 'l2']])
  })
  it('refuses a rack with stock on any shelf', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([{ id: 'l1' }] as any)
    txClient({ holds: true })
    await expect(deleteRack('w1', 'A', '1')).rejects.toThrow('Cannot delete location with stock assigned')
  })
})

describe('deleteEmptyStock', () => {
  const g = { productId: 'p1', variantId: null, subVariantId: 's1' }
  it('says false when the row is not on that shelf', async () => {
    txClient()
    expect(await deleteEmptyStock('loc-1', g)).toBe(false)
  })
  it('deletes a plain row at 0', async () => {
    const c = txClient({ row: { id: 'ss1', quantity: '0', tracked: false, batched: '0' } })
    expect(await deleteEmptyStock('loc-1', g)).toBe(true)
    expect(c.query.mock.calls[0][1]).toEqual(['loc-1', 'p1', null, 's1'])
    expect(c.query).toHaveBeenCalledWith('DELETE FROM shelf_stock WHERE id = $1', ['ss1'])
  })
  it('refuses a plain row that still holds pieces', async () => {
    const c = txClient({ row: { id: 'ss1', quantity: '3', tracked: false, batched: '0' } })
    await expect(deleteEmptyStock('loc-1', g)).rejects.toThrow('This shelf still holds stock of it')
    expect(sqlOf(c).some(q => q.startsWith('DELETE'))).toBe(false)
  })
  it('refuses a batch product row above 0 whose batch is missing: deleting it would take that stock off', async () => {
    const c = txClient({ row: { id: 'ss2', quantity: '5', tracked: true, batched: '0' } })
    await expect(deleteEmptyStock('loc-1', g)).rejects.toThrow('This shelf still holds stock of it')
    expect(sqlOf(c).some(q => q.startsWith('DELETE'))).toBe(false)
  })
  it('deletes a batch product row at 0 without batches here, and resyncs it', async () => {
    const c = txClient({ row: { id: 'ss2', quantity: '0', tracked: true, batched: '0' } })
    expect(await deleteEmptyStock('loc-1', g)).toBe(true)
    const sqls = sqlOf(c)
    const del = sqls.indexOf('DELETE FROM shelf_stock WHERE id = $1')
    expect(del).toBeGreaterThan(-1)
    expect(sqls.slice(del + 1).some(q => q.includes('product_batches'))).toBe(true)
  })
  it('refuses a batch product row whose batches here have units left', async () => {
    txClient({ row: { id: 'ss2', quantity: '0', tracked: true, batched: '2' } })
    await expect(deleteEmptyStock('loc-1', g)).rejects.toThrow('This shelf still holds stock of it')
  })
})

describe('location reads', () => {
  it('getStockAtLocation passes locationId and selects the batch-aware quantity', async () => {
    await getStockAtLocation('loc-1')
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(String(sql)).toContain('FROM shelf_stock ss')
    expect(String(sql)).toContain('p.perishable OR p.serialized')
    expect(params).toEqual(['loc-1'])
  })

  it('getStockAtLocation lists empty rows too, with the line stock, all its shelves and its unit', async () => {
    await getStockAtLocation('loc-1')
    const sql = String(vi.mocked(queryMany).mock.calls[0][0])
    // A batch product counts its batches here; without one here it shows its own count, marked as missing its batch.
    expect(sql).toContain('AND b.q > 0 THEN b.q ELSE ss.quantity END')
    expect(sql).toContain('AND ss.quantity > 0) AS batch_missing')
    expect(sql).not.toMatch(/quantity > 0\s+ORDER BY/)
    for (const col of ['AS stock', 'AS shelved', 'AS unit_name', 'AS unit_meta', 'AS unit_factor', 'AS unit_dimension'])
      expect(sql).toContain(col)
  })

  it('getBatchesAtLocation filters positive remaining and orders by expiry', async () => {
    await getBatchesAtLocation('loc-1')
    const [sql] = vi.mocked(queryMany).mock.calls[0]
    expect(String(sql)).toContain('pb.quantity_remaining > 0')
    expect(String(sql)).toContain('ORDER BY pb.expiry_date ASC NULLS LAST')
  })

  it('getStockForProduct passes nullable variant/sub params', async () => {
    await getStockForProduct('p1')
    expect(vi.mocked(queryMany).mock.calls[0][1]).toEqual(['p1', null, null])
    await getStockForProduct('p1', 'v1', 'sv1')
    expect(vi.mocked(queryMany).mock.calls[1][1]).toEqual(['p1', 'v1', 'sv1'])
  })
})

describe('syncCentralInventory', () => {
  it('product grain: writes product inventory then recomputes status', async () => {
    const { client, calls } = makeTxClient([{ match: 'SUM(quantity)', rows: [{ total: '12' }] }])
    await syncCentralInventory(client, 'p1', null, null)
    expect(calls.some(c => c.sql.includes('UPDATE products SET inventory_quantity = $1'))).toBe(true)
    expect(vi.mocked(recomputeStockStatusForProduct)).toHaveBeenCalledWith(client, 'p1')
  })

  it('variant grain: writes the variant then rolls the product up', async () => {
    const { client, calls } = makeTxClient([{ match: 'SUM(quantity)', rows: [{ total: '5' }] }])
    await syncCentralInventory(client, 'p1', 'v1', null)
    expect(calls.some(c => c.sql.includes('UPDATE product_variants SET inventory_quantity = $1'))).toBe(true)
    expect(calls.some(c => c.sql.includes('SUM(inventory_quantity) FROM product_variants'))).toBe(true)
  })

  it('sub-variant grain: writes binary status inline and cascades to variant + product', async () => {
    const { client, calls } = makeTxClient([{ match: 'SUM(quantity)', rows: [{ total: '0' }] }])
    await syncCentralInventory(client, 'p1', 'v1', 'sv1')
    const svUpdate = calls.find(c => c.sql.includes('UPDATE product_sub_variants SET inventory_quantity'))
    expect(svUpdate!.params).toEqual([0, 'Out of Stock', 'sv1'])
    expect(calls.some(c => c.sql.includes('SUM(sv.inventory_quantity) FROM product_sub_variants'))).toBe(true)
    expect(calls.some(c => c.sql.includes('UPDATE products SET inventory_quantity'))).toBe(true)
  })

  it('sub-variant grain without a variant skips the variant rollup', async () => {
    const { client, calls } = makeTxClient([{ match: 'SUM(quantity)', rows: [{ total: '7' }] }])
    await syncCentralInventory(client, 'p1', null, 'sv1')
    expect(calls.some(c => c.sql.includes('UPDATE product_variants pv SET'))).toBe(false)
    const svUpdate = calls.find(c => c.sql.includes('UPDATE product_sub_variants SET inventory_quantity'))
    expect(svUpdate!.params).toEqual([7, 'In Stock', 'sv1'])
  })
})

describe('decrementNonPerishableShelfStock', () => {
  it('no-ops on non-positive qty', async () => {
    const { client } = makeTxClient()
    await decrementNonPerishableShelfStock(client, 'p1', null, null, 0)
    expect(client.query).not.toHaveBeenCalled()
  })

  it('takes the quantity off the bins in turn on the given tx client', async () => {
    const { client, calls } = makeTxClient([
      { match: 'FOR UPDATE OF ss', rows: [{ id: 's1', quantity: '2.000' }, { id: 's2', quantity: '9.000' }] },
    ])
    await decrementNonPerishableShelfStock(client, 'p1', 'v1', null, 3)
    expect(calls[0].params).toEqual(['p1', 'v1', null, null])
    expect(calls.filter(c => c.sql.startsWith('UPDATE shelf_stock')).map(c => c.params)).toEqual([[0, 's1'], [8, 's2']])
  })

  it('opens its own transaction when no client is passed', async () => {
    const { client } = makeTxClient()
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    await decrementNonPerishableShelfStock(null, 'p1', null, null, 2)
    expect(client.query).toHaveBeenCalled()
  })
})

describe('upsertShelfStock', () => {
  it("'add' increments the existing row", async () => {
    const { client, calls } = makeTxClient([{ match: 'SELECT id, quantity FROM shelf_stock', rows: [{ id: 's1', quantity: '4' }] }])
    await upsertShelfStock(client, {
      locationId: 'l', productId: 'p', variantId: null, subVariantId: null, quantity: 3, mode: 'add',
    })
    const upd = calls.find(c => c.sql.includes('UPDATE shelf_stock SET quantity = $1'))
    expect(upd!.params).toEqual([7, 's1'])
  })

  it("'set' replaces, and a non-positive result deletes the row", async () => {
    const { client, calls } = makeTxClient([{ match: 'SELECT id, quantity FROM shelf_stock', rows: [{ id: 's1', quantity: '4' }] }])
    await upsertShelfStock(client, {
      locationId: 'l', productId: 'p', variantId: null, subVariantId: null, quantity: 0, mode: 'set',
    })
    expect(calls.some(c => c.sql.includes('DELETE FROM shelf_stock WHERE id = $1'))).toBe(true)
  })

  it('inserts when there is no row and quantity is positive', async () => {
    const { client, calls } = makeTxClient([{ match: 'SELECT id, quantity FROM shelf_stock', rows: [] }])
    await upsertShelfStock(client, {
      locationId: 'l', productId: 'p', variantId: 'v', subVariantId: null, quantity: 5, mode: 'add',
    })
    const ins = calls.find(c => c.sql.includes('INSERT INTO shelf_stock'))
    expect(ins!.params).toEqual(['l', 'p', 'v', null, 5])
  })

  it('coerces a non-finite quantity to 0 (no insert)', async () => {
    const { client, calls } = makeTxClient([{ match: 'SELECT id, quantity FROM shelf_stock', rows: [] }])
    await upsertShelfStock(client, {
      locationId: 'l', productId: 'p', variantId: null, subVariantId: null, quantity: NaN, mode: 'set',
    })
    expect(calls.some(c => c.sql.includes('INSERT INTO shelf_stock'))).toBe(false)
  })
})

// Postgres sends a bin's numeric quantity as text.
const BIN = /SELECT id, quantity FROM shelf_stock\s+WHERE location_id/

describe('adjustStock', () => {
  it('adds to an existing row, logs a transaction, and returns the row', async () => {
    const { client, calls, release } = makeTxClient([{ match: BIN, rows: [{ id: 's1', quantity: '5.000' }] }])
    vi.mocked(getClient).mockResolvedValue(client)
    vi.mocked(queryOne).mockResolvedValue({ id: 's1', quantity: '8.000' } as any)
    const row = await adjustStock('l', 'p', null, null, 3, 'recount', 'user-1')
    expect(row).toEqual({ id: 's1', quantity: '8.000' })
    expect(calls.some(c => c.sql === 'BEGIN')).toBe(true)
    expect(calls.some(c => c.sql === 'COMMIT')).toBe(true)
    expect(calls.find(c => c.sql.includes('UPDATE shelf_stock'))!.params).toEqual([8, 's1'])
    const txLog = calls.find(c => c.sql.includes('INSERT INTO shelf_stock_transactions'))
    expect(txLog!.params).toEqual(['l', 'p', null, null, 3, 8, 'recount', 'user-1'])
    expect(release).toHaveBeenCalled()
  })

  it('takes units out of a row, and the stock stays as it is', async () => {
    const { client, calls } = makeTxClient([{ match: BIN, rows: [{ id: 's1', quantity: '5.000' }] }])
    vi.mocked(getClient).mockResolvedValue(client)
    await adjustStock('l', 'p', null, null, -1.5, 'adjustment')
    expect(calls.find(c => c.sql.includes('UPDATE shelf_stock'))!.params).toEqual([3.5, 's1'])
    // The log's columns are integers.
    expect(calls.find(c => c.sql.includes('INSERT INTO shelf_stock_transactions'))!.sql).toContain(
      'ROUND($5::numeric), ROUND($6::numeric)'
    )
    expect(calls.some(c => c.sql.includes('inventory_quantity'))).toBe(false)
  })

  it.each([
    ['products', null, null, 'p'],
    ['product_variants', 'v', null, 'v'],
    ['product_sub_variants', 'v', 'sv', 'sv'],
  ])('locks the row in %s that holds the stock, then the bin, as a sale does', async (table, v, sv, id) => {
    const { client, calls } = makeTxClient([{ match: BIN, rows: [{ id: 's1', quantity: '5.000' }] }])
    vi.mocked(getClient).mockResolvedValue(client)
    await adjustStock('l', 'p', v, sv, 1, 'recount')
    const locks = calls.filter(c => c.sql.includes('FOR UPDATE'))
    expect(locks).toHaveLength(2)
    expect(locks[0]).toEqual({ sql: `SELECT id FROM ${table} WHERE id = $1 FOR UPDATE`, params: [id] })
    expect(locks[1].sql).toMatch(BIN)
  })

  it('deletes the row and returns a zero-quantity stub when it hits 0', async () => {
    const { client } = makeTxClient([{ match: BIN, rows: [{ id: 's1', quantity: '2.000' }] }])
    vi.mocked(getClient).mockResolvedValue(client)
    const row = await adjustStock('l', 'p', null, null, -5, 'sold')
    expect(row.quantity).toBe(0)
    expect(row.id).toBe('s1')
  })

  it('inserts a new row when none exists, and shelving part of the stock leaves the stock as it is', async () => {
    const { client, calls } = makeTxClient([
      { match: BIN, rows: [] },
      { match: 'INSERT INTO shelf_stock ', rows: [{ id: 'new' }] },
    ])
    vi.mocked(getClient).mockResolvedValue(client)
    vi.mocked(queryOne).mockResolvedValue({ id: 'new', quantity: '4.000' } as any)
    const row = await adjustStock('l', 'p', null, null, 4, 'intake')
    expect(row).toEqual({ id: 'new', quantity: '4.000' })
    expect(calls.some(c => c.sql.includes('INSERT INTO shelf_stock '))).toBe(true)
    expect(calls.some(c => c.sql.includes('inventory_quantity'))).toBe(false)
  })

  it('rolls back and rethrows on error', async () => {
    const boom = new Error('db down')
    const query = vi.fn(async (sql: string) => {
      if (sql === 'BEGIN') return { rows: [] }
      if (sql.includes('SELECT id, quantity FROM shelf_stock')) throw boom
      return { rows: [] }
    })
    const release = vi.fn()
    vi.mocked(getClient).mockResolvedValue({ query, release } as any)
    await expect(adjustStock('l', 'p', null, null, 1, 'x')).rejects.toThrow('db down')
    expect(query).toHaveBeenCalledWith('ROLLBACK')
    expect(release).toHaveBeenCalled()
  })
})

describe('warehouse holdings', () => {
  it('are kept in thousandths, so 0.5 kg can move to a shelf in another warehouse', () => {
    expect(readFileSync('admin-service/database/tables/warehouses.sql', 'utf8')).toContain('    stock_quantity numeric(14,3),\n')
  })
})

describe('moveStock guards', () => {
  it('rejects a non-positive quantity', async () => {
    await expect(moveStock('a', 'b', 'p', null, null, 0)).rejects.toThrow('Quantity must be positive')
  })
  it('rejects same source and destination', async () => {
    await expect(moveStock('a', 'a', 'p', null, null, 1)).rejects.toThrow('Source and destination must differ')
  })
})

describe('moveStock — non-perishable', () => {
  it('moves shelf_stock from source to destination and logs both legs', async () => {
    const { client, calls } = makeTxClient([
      { match: 'SELECT perishable FROM products', rows: [{ perishable: false }] },
      // fromRow has location_id param 'from'; toRow has 'to' (empty -> insert at dest)
      { match: BIN, when: p => p[0] === 'from', rows: [{ id: 'from', quantity: '10.000' }] },
    ])
    vi.mocked(getClient).mockResolvedValue(client)
    await moveStock('from', 'to', 'p', null, null, 4, 'user-1')
    const outLog = calls.find(c => c.sql.includes("'move_out'"))
    expect(outLog!.params).toEqual(['from', 'p', null, null, -4, 6, 'user-1'])
    const inLog = calls.find(c => c.sql.includes("'move_in'"))
    expect(inLog!.params).toEqual(['to', 'p', null, null, 4, 4, 'user-1'])
    expect(calls.some(c => c.sql === 'COMMIT')).toBe(true)
  })

  it('adds to a destination that already holds the product, with the stock row locked before both bins', async () => {
    const { client, calls } = makeTxClient([
      { match: 'SELECT perishable FROM products', rows: [{ perishable: false }] },
      { match: BIN, when: p => p[0] === 'from', rows: [{ id: 'from', quantity: '10.000' }] },
      { match: BIN, when: p => p[0] === 'to', rows: [{ id: 'to', quantity: '2.500' }] },
    ])
    vi.mocked(getClient).mockResolvedValue(client)
    await moveStock('from', 'to', 'p', 'v', null, 4)
    expect(calls.filter(c => c.sql.includes('UPDATE shelf_stock')).map(c => c.params)).toEqual([
      [6, 'from'],
      [6.5, 'to'],
    ])
    const logs = calls.filter(c => c.sql.includes('INSERT INTO shelf_stock_transactions'))
    expect(logs.map(c => c.params.slice(4, 6))).toEqual([[-4, 6], [4, 6.5]])
    expect(logs.every(c => c.sql.includes('ROUND($5::numeric), ROUND($6::numeric)'))).toBe(true)
    const locks = calls.filter(c => c.sql.includes('FOR UPDATE'))
    expect(locks.map(c => c.params[0])).toEqual(['v', 'from', 'to'])
    expect(locks[0].sql).toContain('FROM product_variants')
    expect(calls.some(c => c.sql.includes('inventory_quantity'))).toBe(false)
  })

  it('returns crossWarehouse false and leaves holdings alone within one warehouse', async () => {
    const { client, calls } = makeTxClient([
      { match: 'FROM shelf_locations sl JOIN warehouses', rows: [
        { id: 'from', warehouse_id: 'w1', active: true },
        { id: 'to', warehouse_id: 'w1', active: true },
      ] },
      { match: 'SELECT perishable FROM products', rows: [{ perishable: false }] },
      { match: BIN, when: p => p[0] === 'from', rows: [{ id: 'from', quantity: '10.000' }] },
    ])
    vi.mocked(getClient).mockResolvedValue(client)
    expect(await moveStock('from', 'to', 'p', null, null, 4)).toEqual({ crossWarehouse: false })
    expect(calls.some(c => c.sql.includes('product_warehouses'))).toBe(false)
  })

  it('moves the count between the two warehouses\' holdings', async () => {
    const { client, calls } = makeTxClient([
      { match: 'FROM shelf_locations sl JOIN warehouses', rows: [
        { id: 'from', warehouse_id: 'w1', active: true },
        { id: 'to', warehouse_id: 'w2', active: true },
      ] },
      { match: 'SELECT perishable FROM products', rows: [{ perishable: false }] },
      { match: BIN, when: p => p[0] === 'from', rows: [{ id: 'from', quantity: '10.000' }] },
      { match: 'SELECT id, stock_quantity FROM product_warehouses', when: p => p[0] === 'w1', rows: [{ id: 'h1', stock_quantity: 10 }] },
      { match: 'SELECT id, stock_quantity FROM product_warehouses', when: p => p[0] === 'w2', rows: [{ id: 'h2', stock_quantity: 3 }] },
    ])
    vi.mocked(getClient).mockResolvedValue(client)
    expect(await moveStock('from', 'to', 'p', 'v', null, 4)).toEqual({ crossWarehouse: true })
    const dec = calls.find(c => c.sql.includes('GREATEST(0, stock_quantity - $2)'))
    expect(dec!.params).toEqual(['h1', 4])
    const inc = calls.find(c => c.sql.includes('stock_quantity = stock_quantity + $2'))
    expect(inc!.params).toEqual(['h2', 4])
    expect(calls.findIndex(c => c.sql.includes('GREATEST')) < calls.findIndex(c => c.sql === 'COMMIT')).toBe(true)
  })

  it('gives the destination warehouse a holding when none covers the grain', async () => {
    const { client, calls } = makeTxClient([
      { match: 'FROM shelf_locations sl JOIN warehouses', rows: [
        { id: 'from', warehouse_id: 'w1', active: true },
        { id: 'to', warehouse_id: 'w2', active: true },
      ] },
      { match: 'SELECT perishable FROM products', rows: [{ perishable: false }] },
      { match: BIN, when: p => p[0] === 'from', rows: [{ id: 'from', quantity: '10.000' }] },
      { match: 'SELECT id, stock_quantity FROM product_warehouses', when: p => p[0] === 'w1', rows: [{ id: 'h1', stock_quantity: null }] },
    ])
    vi.mocked(getClient).mockResolvedValue(client)
    await moveStock('from', 'to', 'p', 'v', 's', 2)
    expect(calls.some(c => c.sql.includes('GREATEST'))).toBe(false)
    const ins = calls.find(c => c.sql.includes('INSERT INTO product_warehouses'))
    // The source keeps no count, so neither does the new holding.
    expect(ins!.params).toEqual(['w2', 'p', 'v', 's', null])
  })

  it('refuses an inactive destination before touching stock', async () => {
    const { client, calls } = makeTxClient([
      { match: 'FROM shelf_locations sl JOIN warehouses', rows: [
        { id: 'from', warehouse_id: 'w1', active: true },
        { id: 'to', warehouse_id: 'w2', active: false },
      ] },
    ])
    vi.mocked(getClient).mockResolvedValue(client)
    await expect(moveStock('from', 'to', 'p', null, null, 1)).rejects.toThrow('Destination location is inactive')
    expect(calls.some(c => c.sql.includes('shelf_stock'))).toBe(false)
    expect(calls.some(c => c.sql === 'ROLLBACK')).toBe(true)
  })

  it('throws when source lacks enough stock', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql === 'BEGIN') return { rows: [] }
      if (sql.includes('SELECT perishable')) return { rows: [{ perishable: false }] }
      if (sql.includes('SELECT id, quantity FROM shelf_stock')) return { rows: [{ id: 'from', quantity: '1.000' }] }
      return { rows: [] }
    })
    const release = vi.fn()
    vi.mocked(getClient).mockResolvedValue({ query, release } as any)
    await expect(moveStock('from', 'to', 'p', null, null, 5)).rejects.toThrow('Insufficient stock at source location')
    expect(query).toHaveBeenCalledWith('ROLLBACK')
  })
})

describe('moveStock — perishable', () => {
  it('moves whole and split batches FIFO then resyncs', async () => {
    // getClient is called twice: once by moveStock, once inside syncPerishableStock (clientIn passed, so not opened there).
    const { client, calls } = makeTxClient([
      { match: 'SELECT perishable FROM products', rows: [{ perishable: true }] },
      { match: 'FROM product_batches', rows: [
        { id: 'b1', quantity_remaining: '3' },
        { id: 'b2', quantity_remaining: '10' },
      ] },
      // syncPerishableStock queries (batchTotals, existing) default to []; its
      // nested syncCentralInventory needs a SUM(quantity) total row.
      { match: 'location_id IS NULL', rows: [{ total: '8' }] },
    ])
    vi.mocked(getClient).mockResolvedValue(client)
    await moveStock('from', 'to', 'p', null, null, 5, 'user-1')
    // b1 fully moved (take 3 == avail), b2 split (take 2)
    const whole = calls.find(c => c.sql.includes('UPDATE product_batches SET location_id = $1'))
    expect(whole!.params).toEqual(['to', 'b1'])
    const reduce = calls.find(c => c.sql.includes('quantity_remaining = quantity_remaining - $1'))
    expect(reduce!.params).toEqual([2, 'b2'])
    expect(calls.some(c => c.sql.includes('INSERT INTO product_batches'))).toBe(true)
    const outLog = calls.find(c => c.sql.includes("'move_out'"))
    expect(outLog!.params).toEqual(['from', 'p', null, null, -5, 8, 'user-1']) // 13 avail - 5
  })

  it('throws when batches do not cover the quantity', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql === 'BEGIN') return { rows: [] }
      if (sql.includes('SELECT perishable')) return { rows: [{ perishable: true }] }
      if (sql.includes('FROM product_batches')) return { rows: [{ id: 'b1', quantity_remaining: '2' }] }
      return { rows: [] }
    })
    const release = vi.fn()
    vi.mocked(getClient).mockResolvedValue({ query, release } as any)
    await expect(moveStock('from', 'to', 'p', null, null, 5)).rejects.toThrow('Insufficient stock at source location')
  })
})

describe('syncPerishableStock', () => {
  it('updates, inserts and deletes shelf_stock rows from batch totals (own client)', async () => {
    const { client, calls, release } = makeTxClient([
      { match: 'SELECT location_id, COALESCE(SUM(quantity_remaining)', rows: [
        { location_id: 'locA', total: '5' }, // existing -> update
        { location_id: 'locB', total: '0' }, // existing -> delete
        { location_id: 'locC', total: '9' }, // new -> insert
        { location_id: null, total: '3' },   // skipped
      ] },
      { match: /SELECT id, location_id FROM shelf_stock/, rows: [
        { id: 'sA', location_id: 'locA' },
        { id: 'sB', location_id: 'locB' },
        { id: 'sStale', location_id: 'locStale' }, // not in batches -> deleted at the end
      ] },
      { match: 'SUM(quantity)', rows: [{ total: '14' }] }, // syncCentralInventory
    ])
    vi.mocked(getClient).mockResolvedValue(client)
    await syncPerishableStock(null, 'p', null, null)
    expect(calls.some(c => c.sql.includes('UPDATE shelf_stock SET quantity = $1') && (c.params as any[])[1] === 'sA')).toBe(true)
    expect(calls.some(c => c.sql.includes('DELETE FROM shelf_stock WHERE id = $1') && (c.params as any[])[0] === 'sB')).toBe(true)
    expect(calls.some(c => c.sql.includes('INSERT INTO shelf_stock') && (c.params as any[])[0] === 'locC')).toBe(true)
    expect(calls.some(c => c.sql.includes('DELETE FROM shelf_stock WHERE id = $1') && (c.params as any[])[0] === 'sStale')).toBe(true)
    expect(calls.some(c => c.sql === 'BEGIN')).toBe(true)
    expect(calls.some(c => c.sql === 'COMMIT')).toBe(true)
    expect(release).toHaveBeenCalled()
  })

  it('uses the passed-in client without opening/committing its own', async () => {
    const { client, calls } = makeTxClient([
      { match: 'SELECT location_id, COALESCE(SUM(quantity_remaining)', rows: [] },
      { match: /SELECT id, location_id FROM shelf_stock/, rows: [] },
      { match: 'SUM(quantity)', rows: [{ total: '0' }] },
    ])
    await syncPerishableStock(client, 'p', null, null)
    expect(calls.some(c => c.sql === 'BEGIN')).toBe(false)
    expect(calls.some(c => c.sql === 'COMMIT')).toBe(false)
  })

  it('rolls back on error when it owns the client', async () => {
    const boom = new Error('boom')
    const query = vi.fn(async (sql: string) => {
      if (sql === 'BEGIN') return { rows: [] }
      if (sql.includes('SUM(quantity_remaining)')) throw boom
      return { rows: [] }
    })
    const release = vi.fn()
    vi.mocked(getClient).mockResolvedValue({ query, release } as any)
    await expect(syncPerishableStock(null, 'p', null, null)).rejects.toThrow('boom')
    expect(query).toHaveBeenCalledWith('ROLLBACK')
    expect(release).toHaveBeenCalled()
  })
})
