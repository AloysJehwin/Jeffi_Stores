import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@jeffi/tenancy', () => ({
  query: vi.fn(),
  queryMany: vi.fn(),
  queryOne: vi.fn(),
  getClient: vi.fn(),
  withTransaction: vi.fn(),
}))

vi.mock('../../src/lib/inventory.js', () => ({
  recomputeStockStatusForProduct: vi.fn().mockResolvedValue(undefined),
}))

import {
  listWarehouses,
  getWarehouse,
  createWarehouse,
  updateWarehouse,
  deleteWarehouse,
  listLocations,
  getOrCreateOpenShelf,
  getLocation,
  createLocation,
  updateLocation,
  deleteLocation,
  getStockForProduct,
  syncCentralInventory,
  adjustStock,
  moveStock,
  decrementNonPerishableShelfStock,
  restoreNonPerishableShelfStock,
  upsertShelfStock,
} from '../../src/lib/shelf.js'
import { query, queryMany, queryOne, getClient, withTransaction } from '@jeffi/tenancy'

const mockQuery = vi.mocked(query)
const mockQueryMany = vi.mocked(queryMany)
const mockQueryOne = vi.mocked(queryOne)
const mockGetClient = vi.mocked(getClient)

beforeEach(() => {
  vi.resetAllMocks()
})

// Fake transaction client for getClient-based functions. `calls` is a live view
// over query.mock.calls so it stays correct even when a test overrides the
// implementation via client.query.mockImplementation(...).
function fakeClient() {
  const query = vi.fn(async () => ({ rows: [], rowCount: 0 }))
  const release = vi.fn()
  return {
    query,
    release,
    get calls(): { sql: string; params?: any[] }[] {
      return query.mock.calls.map(([sql, params]: any[]) => ({ sql, params }))
    },
  }
}

// ── Warehouse CRUD ────────────────────────────────────────────────────────
describe('warehouse CRUD', () => {
  it('listWarehouses selects ordered by name', async () => {
    mockQueryMany.mockResolvedValue([{ id: 'w1', name: 'A' }] as any)
    const r = await listWarehouses()
    expect(r).toEqual([{ id: 'w1', name: 'A' }])
    expect(mockQueryMany).toHaveBeenCalledWith(expect.stringContaining('ORDER BY name ASC'))
  })

  it('getWarehouse passes the id', async () => {
    mockQueryOne.mockResolvedValue({ id: 'w1' } as any)
    expect(await getWarehouse('w1')).toEqual({ id: 'w1' })
    expect(mockQueryOne).toHaveBeenCalledWith(expect.stringContaining('FROM warehouses WHERE id = $1'), ['w1'])
  })

  it('createWarehouse uppercases the code', async () => {
    mockQueryOne.mockResolvedValue({ id: 'w1', code: 'WH1' } as any)
    await createWarehouse('Main', 'wh1', '1 St')
    expect(mockQueryOne).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO warehouses'), ['Main', 'WH1', '1 St'])
  })

  it('createWarehouse throws when insert returns null', async () => {
    mockQueryOne.mockResolvedValue(null as any)
    await expect(createWarehouse('Main', 'wh1')).rejects.toThrow('Insert failed')
  })

  it('updateWarehouse builds the SET list and uppercases code', async () => {
    mockQueryOne.mockResolvedValue({ id: 'w1' } as any)
    await updateWarehouse('w1', { name: 'New', code: 'ab', is_active: false })
    const [sql, params] = mockQueryOne.mock.calls[0]
    expect(sql).toContain('UPDATE warehouses SET')
    expect(params).toEqual(['New', 'AB', false, 'w1'])
  })

  it('updateWarehouse throws when no fields given', async () => {
    await expect(updateWarehouse('w1', {})).rejects.toThrow('No fields to update')
  })

  it('updateWarehouse throws when row not found', async () => {
    mockQueryOne.mockResolvedValue(null as any)
    await expect(updateWarehouse('w1', { name: 'X' })).rejects.toThrow('Warehouse not found')
  })

  it('deleteWarehouse refuses when stock is assigned', async () => {
    mockQueryOne.mockResolvedValue({ c: '3' } as any)
    await expect(deleteWarehouse('w1')).rejects.toThrow('Cannot delete warehouse with stock assigned')
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it('deleteWarehouse deletes when no stock', async () => {
    mockQueryOne.mockResolvedValue({ c: '0' } as any)
    mockQuery.mockResolvedValue({ rows: [] } as any)
    await deleteWarehouse('w1')
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM warehouses'), ['w1'])
  })
})

// ── Location CRUD ─────────────────────────────────────────────────────────
describe('location CRUD', () => {
  it('listLocations with warehouse filter passes the id', async () => {
    mockQueryMany.mockResolvedValue([] as any)
    await listLocations('w1')
    const [sql, params] = mockQueryMany.mock.calls[0]
    expect(sql).toContain('WHERE sl.warehouse_id = $1')
    expect(params).toEqual(['w1'])
  })

  it('listLocations without filter uses no params', async () => {
    mockQueryMany.mockResolvedValue([] as any)
    await listLocations()
    expect(mockQueryMany.mock.calls[0][1]).toEqual([])
  })

  it('getOrCreateOpenShelf returns existing id without inserting', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'loc-open' } as any)
    expect(await getOrCreateOpenShelf('w1', 'WH1')).toBe('loc-open')
    expect(mockQueryOne).toHaveBeenCalledOnce()
  })

  it('getOrCreateOpenShelf creates one when none exists', async () => {
    mockQueryOne
      .mockResolvedValueOnce(null as any) // no existing
      .mockResolvedValueOnce({ id: 'loc-new' } as any) // insert
    expect(await getOrCreateOpenShelf('w1', 'WH1')).toBe('loc-new')
    const insertCall = mockQueryOne.mock.calls[1]
    expect(insertCall[0]).toContain('INSERT INTO shelf_locations')
    expect(insertCall[1]).toEqual(['w1', 'WH1-OPEN'])
  })

  it('getLocation passes the id', async () => {
    mockQueryOne.mockResolvedValue({ id: 'loc1' } as any)
    await getLocation('loc1')
    expect(mockQueryOne).toHaveBeenCalledWith(expect.stringContaining('WHERE sl.id = $1'), ['loc1'])
  })

  it('createLocation builds display code and uppercases aisle/shelf', async () => {
    mockQueryOne
      .mockResolvedValueOnce({ code: 'WH1' } as any) // warehouse lookup
      .mockResolvedValueOnce({ id: 'loc1' } as any) // insert
    await createLocation('w1', 'a1', 'R2', 's3', 'b4', 'note')
    const insertCall = mockQueryOne.mock.calls[1]
    // display_code = WH1-A1-R2-S3-b4 ; params order: wh,aisle,rack,shelf,bin,display,notes
    expect(insertCall[1]).toEqual(['w1', 'A1', 'R2', 'S3', 'b4', 'WH1-A1-R2-S3-b4', 'note'])
  })

  it('createLocation throws when warehouse not found', async () => {
    mockQueryOne.mockResolvedValueOnce(null as any)
    await expect(createLocation('w1', 'a', 'r', 's')).rejects.toThrow('Warehouse not found')
  })

  it('updateLocation recomputes display code from current + changed fields', async () => {
    // getLocation (current) then the UPDATE
    mockQueryOne
      .mockResolvedValueOnce({
        id: 'loc1',
        warehouse_code: 'WH1',
        aisle_code: 'A1',
        rack_code: 'R1',
        shelf_code: 'S1',
        bin_code: null,
      } as any)
      .mockResolvedValueOnce({ id: 'loc1' } as any)
    await updateLocation('loc1', { aisle_code: 'a2', is_active: false })
    const upd = mockQueryOne.mock.calls[1]
    expect(upd[0]).toContain('UPDATE shelf_locations SET')
    // new display: WH1-A2-R1-S1 (bin null) ; display_code param is index 4
    expect(upd[1]).toContain('WH1-A2-R1-S1')
    expect(upd[1]).toContain(false)
  })

  it('updateLocation throws when current location missing', async () => {
    mockQueryOne.mockResolvedValueOnce(null as any)
    await expect(updateLocation('loc1', { notes: 'x' })).rejects.toThrow('Location not found')
  })

  it('deleteLocation refuses with stock, deletes without', async () => {
    mockQueryOne.mockResolvedValueOnce({ c: '2' } as any)
    await expect(deleteLocation('loc1')).rejects.toThrow('Cannot delete location with stock assigned')

    mockQueryOne.mockResolvedValueOnce({ c: '0' } as any)
    mockQuery.mockResolvedValue({ rows: [] } as any)
    await deleteLocation('loc1')
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM shelf_locations'), ['loc1'])
  })

  it('getStockForProduct passes nullable variant/sub-variant', async () => {
    mockQueryMany.mockResolvedValue([] as any)
    await getStockForProduct('p1')
    expect(mockQueryMany.mock.calls[0][1]).toEqual(['p1', null, null])
  })
})

// ── syncCentralInventory ──────────────────────────────────────────────────
describe('syncCentralInventory', () => {
  it('product grain: writes the product inventory_quantity from shelf total', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SUM\(quantity\)/i.test(sql)) return { rows: [{ total: '42' }] }
      if (/inventory_sync/i.test(sql)) return { rows: [{ inventory_sync: false }] }
      return { rows: [] }
    })
    await syncCentralInventory(client, 'p1', null, null)
    const prodUpd = client.calls.find(c => /UPDATE products SET inventory_quantity = \$1/i.test(c.sql))
    expect(prodUpd?.params).toEqual([42, 'p1'])
  })

  it('variant grain: writes variant then rolls up to product', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SUM\(quantity\)/i.test(sql)) return { rows: [{ total: '5' }] }
      return { rows: [] }
    })
    await syncCentralInventory(client, 'p1', 'v1', null)
    expect(client.calls.some(c => /UPDATE product_variants SET inventory_quantity = \$1/i.test(c.sql))).toBe(true)
    expect(client.calls.some(c => /UPDATE products SET inventory_quantity = COALESCE/i.test(c.sql))).toBe(true)
  })

  it('sub-variant grain: writes sub-variant with binary status + cascades up', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SUM\(quantity\)/i.test(sql)) return { rows: [{ total: '0' }] }
      return { rows: [] }
    })
    await syncCentralInventory(client, 'p1', 'v1', 'sv1')
    const svUpd = client.calls.find(c => /UPDATE product_sub_variants SET inventory_quantity/i.test(c.sql))
    // total 0 → 'Out of Stock'
    expect(svUpd?.params).toEqual([0, 'Out of Stock', 'sv1'])
  })
})

// ── adjustStock ───────────────────────────────────────────────────────────
// Postgres sends numeric quantities as text.
describe('adjustStock', () => {
  it('adds to an existing row and commits', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) return { rows: [{ id: 'ss1', quantity: '10.000' }] }
      return { rows: [] }
    })
    mockGetClient.mockResolvedValue(client as any)
    mockQueryOne.mockResolvedValue({ id: 'ss1', quantity: '15.000' } as any) // final SELECT * row
    const r = await adjustStock('loc1', 'p1', null, null, 5, 'manual count')
    // 10 + 5 = 15 → UPDATE
    expect(client.calls.some(c => /UPDATE shelf_stock SET quantity = \$1/i.test(c.sql) && c.params?.[0] === 15)).toBe(true)
    const log = client.calls.find(c => /INSERT INTO shelf_stock_transactions/i.test(c.sql))
    expect(log?.params?.slice(4, 6)).toEqual([5, 15])
    expect(client.calls.some(c => c.sql === 'COMMIT')).toBe(true)
    expect(client.release).toHaveBeenCalled()
    expect(r.quantity).toBe('15.000')
  })

  it('takes units out of a row and leaves the stock as it is, locking the stock row before the bin', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) return { rows: [{ id: 'ss1', quantity: '10.000' }] }
      return { rows: [] }
    })
    mockGetClient.mockResolvedValue(client as any)
    await adjustStock('loc1', 'p1', 'v1', null, -2.5, 'adjustment')
    expect(client.calls.find(c => /UPDATE shelf_stock/i.test(c.sql))?.params).toEqual([7.5, 'ss1'])
    // The log's columns are integers.
    const log = client.calls.find(c => /INSERT INTO shelf_stock_transactions/i.test(c.sql))
    expect(log?.sql).toContain('ROUND($5::numeric), ROUND($6::numeric)')
    expect(client.calls.some(c => /inventory_quantity/i.test(c.sql))).toBe(false)
    const locks = client.calls.filter(c => /FOR UPDATE/.test(c.sql))
    expect(locks[0]).toEqual({ sql: 'SELECT id FROM product_variants WHERE id = $1 FOR UPDATE', params: ['v1'] })
    expect(locks[1].sql).toContain('FROM shelf_stock')
  })

  it('deletes the row when the adjusted quantity reaches 0 and returns a zero stub', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) return { rows: [{ id: 'ss1', quantity: '3.000' }] }
      return { rows: [] }
    })
    mockGetClient.mockResolvedValue(client as any)
    const r = await adjustStock('loc1', 'p1', null, null, -3, 'depleted')
    expect(client.calls.some(c => /DELETE FROM shelf_stock/i.test(c.sql))).toBe(true)
    expect(r.quantity).toBe(0)
  })

  it('inserts a new row when none exists, and shelving part of the stock leaves the stock as it is', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) return { rows: [] }
      if (/INSERT INTO shelf_stock .*RETURNING/is.test(sql)) return { rows: [{ id: 'new1' }] }
      return { rows: [] }
    })
    mockGetClient.mockResolvedValue(client as any)
    mockQueryOne.mockResolvedValue({ id: 'new1', quantity: '7.000' } as any) // final SELECT * row
    const r = await adjustStock('loc1', 'p1', null, null, 7, 'receive')
    expect(client.calls.some(c => /INSERT INTO shelf_stock/i.test(c.sql))).toBe(true)
    expect(client.calls.some(c => /inventory_quantity/i.test(c.sql))).toBe(false)
    expect(r.id).toBe('new1')
  })

  it('rolls back and rethrows on error', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) throw new Error('boom')
      return { rows: [] }
    })
    mockGetClient.mockResolvedValue(client as any)
    await expect(adjustStock('loc1', 'p1', null, null, 1, 'x')).rejects.toThrow('boom')
    expect(client.calls.some(c => c.sql === 'ROLLBACK')).toBe(true)
    expect(client.release).toHaveBeenCalled()
  })
})

// ── moveStock ─────────────────────────────────────────────────────────────
describe('moveStock', () => {
  it('rejects non-positive qty', async () => {
    await expect(moveStock('a', 'b', 'p1', null, null, 0)).rejects.toThrow('Quantity must be positive')
  })
  it('rejects same source and destination', async () => {
    await expect(moveStock('a', 'a', 'p1', null, null, 5)).rejects.toThrow('Source and destination must differ')
  })

  it('non-perishable: moves shelf_stock, deletes empty source, inserts at destination', async () => {
    const client = fakeClient()
    let fromSeen = 0
    client.query.mockImplementation(async (sql: string, params?: any[]) => {
      if (/SELECT perishable FROM products/i.test(sql)) return { rows: [{ perishable: false }] }
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) {
        // first call = from (loc A, qty 5), second = to (none)
        fromSeen++
        return fromSeen === 1 ? { rows: [{ id: 'f1', quantity: '5.000' }] } : { rows: [] }
      }
      return { rows: [] }
    })
    mockGetClient.mockResolvedValue(client as any)
    await moveStock('A', 'B', 'p1', null, null, 5)
    // moving all 5 of 5 → delete source row
    expect(client.calls.some(c => /DELETE FROM shelf_stock/i.test(c.sql))).toBe(true)
    // destination has no row → INSERT
    expect(client.calls.some(c => /INSERT INTO shelf_stock/i.test(c.sql))).toBe(true)
    expect(client.calls.some(c => c.sql === 'COMMIT')).toBe(true)
  })

  it('non-perishable: throws when source has insufficient stock', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT perishable FROM products/i.test(sql)) return { rows: [{ perishable: false }] }
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) return { rows: [{ id: 'f1', quantity: '2.000' }] }
      return { rows: [] }
    })
    mockGetClient.mockResolvedValue(client as any)
    await expect(moveStock('A', 'B', 'p1', null, null, 5)).rejects.toThrow('Insufficient stock at source location')
    expect(client.calls.some(c => c.sql === 'ROLLBACK')).toBe(true)
  })

  it('non-perishable: partial move updates source and increments existing destination', async () => {
    const client = fakeClient()
    let fromSeen = 0
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT perishable FROM products/i.test(sql)) return { rows: [{ perishable: false }] }
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) {
        fromSeen++
        return fromSeen === 1 ? { rows: [{ id: 'f1', quantity: '10.000' }] } : { rows: [{ id: 't1', quantity: '4.500' }] }
      }
      return { rows: [] }
    })
    mockGetClient.mockResolvedValue(client as any)
    await moveStock('A', 'B', 'p1', null, null, 3)
    // source 10-3=7 UPDATE, destination 4.5+3=7.5 UPDATE
    const updates = client.calls.filter(c => /UPDATE shelf_stock SET quantity = \$1/i.test(c.sql))
    expect(updates.map(c => c.params)).toEqual([[7, 'f1'], [7.5, 't1']])
    const logs = client.calls.filter(c => /INSERT INTO shelf_stock_transactions/i.test(c.sql))
    expect(logs.map(c => c.params?.slice(4, 6))).toEqual([[-3, 7], [3, 7.5]])
    expect(logs.every(c => c.sql.includes('ROUND($5::numeric), ROUND($6::numeric)'))).toBe(true)
    // the stock row, then both bins
    expect(client.calls.filter(c => /FOR UPDATE/.test(c.sql)).map(c => c.params?.[0])).toEqual(['p1', 'A', 'B'])
  })
})

// ── decrementNonPerishableShelfStock ──────────────────────────────────────
describe('decrementNonPerishableShelfStock', () => {
  // The bins in the order the query returns them; `writes` is what the sale leaves in each it touches.
  function bins(...held: [id: string, quantity: string][]) {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => ({
      rows: sql.includes('FOR UPDATE OF ss') ? held.map(([id, quantity]) => ({ id, location_id: `loc-${id}`, quantity })) : [],
    }))
    const writes = () => client.calls.filter(c => c.sql.startsWith('UPDATE shelf_stock')).map(c => c.params)
    return { client, writes }
  }

  it('no-op when qty <= 0', async () => {
    const client = fakeClient()
    await decrementNonPerishableShelfStock(client, 'p1', null, null, 0)
    expect(client.query).not.toHaveBeenCalled()
  })
  it('takes a sale from one bin on the passed client', async () => {
    const { client, writes } = bins(['A', '10.000'])
    await decrementNonPerishableShelfStock(client, 'p1', 'v1', null, 4)
    expect(client.calls[0].params).toEqual(['p1', 'v1', null, null])
    expect(writes()).toEqual([[6, 'A']])
  })
  it('empties several bins one at a time and leaves the rest alone', async () => {
    const { client, writes } = bins(['A', '5.000'], ['B', '4.000'], ['C', '1.000'])
    await decrementNonPerishableShelfStock(client, 'p1', null, null, 7, 'wh-2')
    expect(client.calls[0].sql).toContain('(sl.warehouse_id = $4) IS TRUE DESC, w.is_default DESC, ss.quantity DESC')
    expect(client.calls[0].params).toEqual(['p1', null, null, 'wh-2'])
    expect(writes()).toEqual([[0, 'A'], [2, 'B']])
    expect(client.query).toHaveBeenLastCalledWith(expect.stringContaining('quantity <= 0'), ['p1', null, null])
  })
  it('takes what is there when more is sold than is shelved', async () => {
    const { client, writes } = bins(['A', '2.000'], ['B', '1.000'])
    await decrementNonPerishableShelfStock(client, 'p1', null, null, 10)
    expect(writes()).toEqual([[0, 'A'], [0, 'B']])
  })
  it('logs each bin it takes from against the order or sale it is for', async () => {
    const { client } = bins(['A', '2.000'], ['B', '4.000'])
    await decrementNonPerishableShelfStock(client, 'p1', null, null, 3, null, 'sale-1')
    const log = client.calls.filter(c => c.sql.startsWith('INSERT INTO shelf_stock_transactions')).map(c => c.params)
    expect(log).toEqual([
      ['loc-A', 'p1', null, null, -2, 0, 'sale-1'],
      ['loc-B', 'p1', null, null, -1, 3, 'sale-1'],
    ])
  })
  it('opens its own transaction when no client passed', async () => {
    const { client, writes } = bins(['A', '2.000'])
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    await decrementNonPerishableShelfStock(null, 'p1', null, null, 2)
    expect(writes()).toEqual([[0, 'A']])
  })
})

// ── restoreNonPerishableShelfStock ────────────────────────────────────────
describe('restoreNonPerishableShelfStock', () => {
  // Central stock (already back up), the bins of the grain, where the order's sale took from, the open shelf.
  function shelves(o: { stock: string; bins?: [loc: string, quantity: string][]; sold?: string; open?: string }) {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => ({
      rows: /SELECT inventory_quantity FROM/.test(sql)
        ? [{ inventory_quantity: o.stock }]
        : sql.includes('FOR UPDATE OF ss')
          ? (o.bins ?? []).map(([location_id, quantity]) => ({ location_id, quantity }))
          : sql.includes('FROM shelf_stock_transactions t')
            ? (o.sold ? [{ location_id: o.sold }] : [])
            : sql.includes("aisle_code = 'OPEN'")
              ? (o.open ? [{ id: o.open }] : [])
              : [],
    }))
    const added = () => client.calls.filter(c => c.sql.startsWith('INSERT INTO shelf_stock')).map(c => c.params)
    return { client, added }
  }

  it('no-op when qty <= 0', async () => {
    const client = fakeClient()
    await restoreNonPerishableShelfStock(client, 'p1', null, null, 0)
    expect(client.query).not.toHaveBeenCalled()
  })
  it('puts it back in the bin its order took from, up to what the shelves miss of the central stock', async () => {
    const { client, added } = shelves({ stock: '20', bins: [['loc-A', '5']], sold: 'loc-S' })
    await restoreNonPerishableShelfStock(client, 'p1', null, 's1', 30, 'wh-2', 'ord-1')
    expect(client.calls[0].sql).toContain('FROM product_sub_variants')
    expect(client.calls[1].params).toEqual(['p1', null, 's1', 'wh-2'])
    expect(added()).toEqual([['loc-S', 'p1', null, 's1', 15]])
  })
  it('without a log of the sale, the bin touched last; nothing when the shelves already hold it all', async () => {
    const touched = shelves({ stock: '12', bins: [['loc-A', '2'], ['loc-B', '1']] })
    await restoreNonPerishableShelfStock(touched.client, 'p1', 'v1', null, 4)
    expect(touched.client.calls[0].sql).toContain('FROM product_variants')
    expect(touched.added()).toEqual([['loc-A', 'p1', 'v1', null, 4]])
    const full = shelves({ stock: '5', bins: [['loc-A', '5']], sold: 'loc-S' })
    await restoreNonPerishableShelfStock(full.client, 'p1', null, null, 3, null, 'ord-1')
    expect(full.added()).toEqual([])
  })
  it('no bin at all: the open shelf only when these are the only units in stock', async () => {
    const others = shelves({ stock: '9', open: 'loc-O' })
    await restoreNonPerishableShelfStock(others.client, 'p1', null, null, 4)
    expect(others.added()).toEqual([])
    const only = shelves({ stock: '4', open: 'loc-O' })
    await restoreNonPerishableShelfStock(only.client, 'p1', null, null, 4, 'wh-1')
    expect(only.added()).toEqual([['loc-O', 'p1', null, null, 4]])
    const none = shelves({ stock: '4' })
    await restoreNonPerishableShelfStock(none.client, 'p1', null, null, 4)
    expect(none.added()).toEqual([])
  })
})

// ── upsertShelfStock ──────────────────────────────────────────────────────
describe('upsertShelfStock', () => {
  it("mode 'add' increments the existing quantity", async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) return { rows: [{ id: 'ss1', quantity: '5' }] }
      return { rows: [] }
    })
    await upsertShelfStock(client, {
      locationId: 'loc1',
      productId: 'p1',
      variantId: null,
      subVariantId: null,
      quantity: 3,
      mode: 'add',
    })
    const upd = client.calls.find(c => /UPDATE shelf_stock SET quantity = \$1/i.test(c.sql))
    expect(upd?.params).toEqual([8, 'ss1']) // 5 + 3
  })

  it("mode 'set' replaces the quantity", async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) return { rows: [{ id: 'ss1', quantity: '5' }] }
      return { rows: [] }
    })
    await upsertShelfStock(client, {
      locationId: 'loc1',
      productId: 'p1',
      variantId: null,
      subVariantId: null,
      quantity: 2,
      mode: 'set',
    })
    const upd = client.calls.find(c => /UPDATE shelf_stock SET quantity = \$1/i.test(c.sql))
    expect(upd?.params).toEqual([2, 'ss1'])
  })

  it('deletes the row when the resulting quantity is <= 0', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) return { rows: [{ id: 'ss1', quantity: '2' }] }
      return { rows: [] }
    })
    await upsertShelfStock(client, {
      locationId: 'loc1',
      productId: 'p1',
      variantId: null,
      subVariantId: null,
      quantity: -2,
      mode: 'add',
    })
    expect(client.calls.some(c => /DELETE FROM shelf_stock/i.test(c.sql))).toBe(true)
  })

  it('inserts a new row when none exists and quantity > 0', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) return { rows: [] }
      return { rows: [] }
    })
    await upsertShelfStock(client, {
      locationId: 'loc1',
      productId: 'p1',
      variantId: null,
      subVariantId: null,
      quantity: 6,
      mode: 'set',
    })
    const ins = client.calls.find(c => /INSERT INTO shelf_stock/i.test(c.sql))
    expect(ins?.params).toEqual(['loc1', 'p1', null, null, 6])
  })

  it('coerces a non-finite quantity to 0 (no insert)', async () => {
    const client = fakeClient()
    client.query.mockImplementation(async (sql: string) => {
      if (/SELECT id, quantity FROM shelf_stock/i.test(sql)) return { rows: [] }
      return { rows: [] }
    })
    await upsertShelfStock(client, {
      locationId: 'loc1',
      productId: 'p1',
      variantId: null,
      subVariantId: null,
      quantity: NaN,
      mode: 'set',
    })
    expect(client.calls.some(c => /INSERT INTO shelf_stock/i.test(c.sql))).toBe(false)
  })
})
