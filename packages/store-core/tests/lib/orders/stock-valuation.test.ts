import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))

const dbQueryOne = vi.fn<(...a: any[]) => any>(async () => null)
const dbQueryMany = vi.fn<(...a: any[]) => any>(async () => [])
vi.mock('@/lib/shared/db', () => ({
  queryOne: (...a: any[]) => (dbQueryOne as any)(...a),
  queryMany: (...a: any[]) => (dbQueryMany as any)(...a),
}))
let tenant: string | null = 't1'
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: async () => tenant }))
vi.mock('@/lib/catalog/search', () => ({
  buildProductSearchClause: vi.fn((_s: string, _n: string, _k: string, _v: string, i: number) => ({ clause: `rows.name ILIKE $${i}`, params: ['%q%'], nextIdx: i + 1 })),
  buildProductSearchRank: vi.fn((_s: string, _n: string, _v: string, i: number) => ({ rank: `rank($${i})`, params: ['rk'], nextIdx: i + 1 })),
}))

import {
  valuationRows,
  valuationWhere,
  getStockValuationPage,
  getStockValuationTotals,
  cachedValuationTotals,
  forgetValuationTotals,
} from '@/lib/orders/stock-valuation'

beforeEach(() => {
  vi.clearAllMocks()
  dbQueryOne.mockReset().mockResolvedValue(null)
  dbQueryMany.mockReset().mockResolvedValue([])
  tenant = 't1'
  forgetValuationTotals()
})

describe('valuationRows', () => {
  it('keeps the lean form free of unit and batch lookups', () => {
    const sql = valuationRows()
    expect(sql.match(/UNION ALL/g)).toHaveLength(2)
    expect(sql).toContain('p.search_vector')
    expect(sql).not.toContain('product_units')
    expect(sql).not.toContain('product_batches')
    expect(sql).not.toMatch(/\$\d/)
  })

  it('adds the selling unit for a sort by unit', () => {
    const sql = valuationRows({ units: true })
    expect(sql).toContain('su.display_label AS sell_unit_label')
    expect(sql).not.toContain('product_batches')
  })

  it('limits the page form to the products in $1, with their units and open batches', () => {
    const sql = valuationRows({ page: true })
    expect(sql).toContain('open_batches AS')
    expect(sql).toContain('quantity_remaining > 0 AND product_id = ANY($1::uuid[])')
    expect(sql.match(/p\.id = ANY\(\$1::uuid\[\]\)/g)).toHaveLength(3)
    for (const col of ['batch_qty_total', 'base_unit_label', 'sell_unit_factor', 'has_variants', 'p.perishable', 'p.serialized', 'p.category_id', 'p.sku,'])
      expect(sql).toContain(col)
    expect(sql).not.toContain('search_vector')
  })

  it('matches each leaf to its own batches', () => {
    const sql = valuationRows({ page: true })
    expect(sql).toContain('bq.variant_id IS NOT DISTINCT FROM NULL::uuid')
    expect(sql).toContain('bq.variant_id IS NOT DISTINCT FROM pv.id')
    expect(sql).toContain('bq.sub_variant_id IS NOT DISTINCT FROM sv.id')
  })
})

describe('valuationWhere', () => {
  it('is empty without filters', () => {
    expect(valuationWhere({})).toEqual({ sql: '', params: [], next: 1 })
  })

  it('searches names, SKUs and variant names', () => {
    const w = valuationWhere({ search: ' screw ' })
    expect(w.sql).toBe('WHERE (rows.name ILIKE $1 OR rows.variant_name ILIKE $2 OR rows.sub_variant_name ILIKE $2)')
    expect(w.params).toEqual(['%q%', '%screw%'])
    expect(w.next).toBe(3)
  })

  it('filters category, brand and low stock from the given index on', () => {
    const w = valuationWhere({ categoryName: 'Fasteners', brandName: 'Unbrako', stockStatus: 'low_stock' }, 4)
    expect(w.sql).toBe(
      'WHERE rows.category_name = $4 AND rows.brand_name = $5 AND rows.inventory_quantity > 0 AND rows.inventory_quantity <= 5'
    )
    expect(w.params).toEqual(['Fasteners', 'Unbrako'])
    expect(w.next).toBe(6)
  })

  it('filters in stock and out of stock', () => {
    expect(valuationWhere({ stockStatus: 'in_stock' }).sql).toBe('WHERE rows.inventory_quantity > 0')
    expect(valuationWhere({ stockStatus: 'out_of_stock' }).sql).toBe('WHERE rows.inventory_quantity <= 0')
  })

  it('applies the list filters as a product scope', () => {
    const scope = { empty: false, inIds: (col: string, i: number) => ({ sql: ` AND ${col} IN (SELECT id FROM t WHERE x = $${i})`, params: ['v'] }) }
    const w = valuationWhere({ scope: scope as any }, 2)
    expect(w).toEqual({ sql: 'WHERE rows.id IN (SELECT id FROM t WHERE x = $2)', params: ['v'], next: 3 })
  })

  it('ignores an empty scope', () => {
    const scope = { empty: true, inIds: () => ({ sql: ' AND FALSE', params: [] }) }
    expect(valuationWhere({ scope: scope as any }).sql).toBe('')
  })
})

describe('getStockValuationPage', () => {
  it('asks one product past the page and loads the rows of the page only', async () => {
    dbQueryMany
      .mockResolvedValueOnce([{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }])
      .mockResolvedValueOnce([{ id: 'p1', name: 'Bolt' }, { id: 'p2', name: 'Nut' }])
    const r = await getStockValuationPage({ limit: 2, offset: 4 })
    expect(r).toEqual({ products: [{ id: 'p1', name: 'Bolt' }, { id: 'p2', name: 'Nut' }], hasMore: true })
    const [idSql, idParams] = dbQueryMany.mock.calls[0]
    expect(idSql).toContain('GROUP BY rows.id ORDER BY MIN(rows.name), MIN(rows.name), rows.id LIMIT $1 OFFSET $2')
    expect(idSql).not.toContain('product_batches')
    expect(idParams).toEqual([3, 4])
    const [rowSql, rowParams] = dbQueryMany.mock.calls[1]
    expect(rowSql).toContain('ORDER BY array_position($1::uuid[], rows.id), rows.variant_name, rows.sub_variant_name')
    expect(rowParams).toEqual([['p1', 'p2']])
  })

  it('has no more after a short page', async () => {
    dbQueryMany.mockResolvedValueOnce([{ id: 'p1' }]).mockResolvedValueOnce([{ id: 'p1' }])
    expect((await getStockValuationPage({ limit: 2 })).hasMore).toBe(false)
  })

  it('skips the rows query for an empty page', async () => {
    dbQueryMany.mockResolvedValueOnce(null)
    expect(await getStockValuationPage()).toEqual({ products: [], hasMore: false })
    expect(dbQueryMany).toHaveBeenCalledTimes(1)
  })

  it('keeps the page size between 1 and 200', async () => {
    await getStockValuationPage({ limit: 5000 })
    await getStockValuationPage({ limit: -3 })
    expect(dbQueryMany.mock.calls[0][1]).toEqual([201, 0])
    expect(dbQueryMany.mock.calls[1][1]).toEqual([2, 0])
  })

  it('ranks a search without a chosen sort', async () => {
    await getStockValuationPage({ search: 'bolt', limit: 10 })
    const [sql, params] = dbQueryMany.mock.calls[0]
    expect(sql).toContain('ORDER BY MIN(rank($3)) ASC, MIN(rows.name), MIN(rows.name), rows.id LIMIT $4 OFFSET $5')
    expect(params).toEqual(['%q%', '%bolt%', 'rk', 11, 0])
  })

  it('joins the selling unit only for a sort by unit', async () => {
    await getStockValuationPage({ sort: 'value', dir: 'desc' })
    await getStockValuationPage({ sort: 'unit', dir: 'desc' })
    expect(dbQueryMany.mock.calls[0][0]).not.toContain('product_units')
    expect(dbQueryMany.mock.calls[0][0]).toContain('ORDER BY SUM(rows.stock_value) DESC NULLS LAST')
    expect(dbQueryMany.mock.calls[1][0]).toContain('product_units')
    expect(dbQueryMany.mock.calls[1][0]).toContain('ORDER BY MIN(COALESCE(rows.sell_unit_label, rows.sell_unit)) DESC NULLS LAST')
  })
})

describe('getStockValuationTotals', () => {
  it('counts, values and in-stock products in one pass', async () => {
    dbQueryOne.mockResolvedValueOnce({ total: 3, total_value: '450.754', total_value_incl: '531.9', in_stock: 2 })
    const r = await getStockValuationTotals({ brandName: 'Unbrako' })
    expect(r).toEqual({ total: 3, totalValue: 450.75, totalValueInclGst: 531.9, inStockCount: 2 })
    expect(dbQueryOne).toHaveBeenCalledTimes(1)
    const [sql, params] = dbQueryOne.mock.calls[0]
    expect(sql).toContain('COUNT(DISTINCT rows.id) FILTER (WHERE rows.inventory_quantity > 0)')
    expect(sql).toContain('FROM rows WHERE rows.brand_name = $1')
    expect(sql).not.toContain('product_units')
    expect(params).toEqual(['Unbrako'])
  })

  it('reads an empty store as zeros', async () => {
    expect(await getStockValuationTotals()).toEqual({ total: 0, totalValue: 0, totalValueInclGst: 0, inStockCount: 0 })
  })
})

describe('cachedValuationTotals', () => {
  const row = { total: 1, total_value: '10', total_value_incl: '11.8', in_stock: 1 }

  it('answers the same filters from the copy for 30 seconds', async () => {
    dbQueryOne.mockResolvedValue(row)
    await cachedValuationTotals('k', {}, { now: 1000 })
    expect(await cachedValuationTotals('k', {}, { now: 30_999 })).toEqual({ total: 1, totalValue: 10, totalValueInclGst: 11.8, inStockCount: 1 })
    expect(dbQueryOne).toHaveBeenCalledTimes(1)
    await cachedValuationTotals('k', {}, { now: 31_000 })
    expect(dbQueryOne).toHaveBeenCalledTimes(2)
  })

  it('keeps filters and stores apart', async () => {
    dbQueryOne.mockResolvedValue(row)
    await cachedValuationTotals('a', {}, { now: 0 })
    await cachedValuationTotals('b', {}, { now: 0 })
    tenant = 't2'
    await cachedValuationTotals('a', {}, { now: 0 })
    expect(dbQueryOne).toHaveBeenCalledTimes(3)
  })

  it('works the totals out anew when asked, and after a stock change', async () => {
    dbQueryOne.mockResolvedValue(row)
    await cachedValuationTotals('k', {}, { now: 0 })
    await cachedValuationTotals('k', {}, { now: 1, fresh: true })
    forgetValuationTotals()
    await cachedValuationTotals('k', {}, { now: 2 })
    expect(dbQueryOne).toHaveBeenCalledTimes(3)
  })

  it('does not keep a failed pass', async () => {
    dbQueryOne.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(row)
    const err = await cachedValuationTotals('k', {}, { now: 0 }).catch(e => e)
    expect(err.message).toBe('down')
    expect((await cachedValuationTotals('k', {}, { now: 1 })).total).toBe(1)
  })

  it('holds at most 200 filter sets, the oldest going first', async () => {
    dbQueryOne.mockResolvedValue(row)
    for (let n = 0; n <= 200; n++) await cachedValuationTotals(`k${n}`, {}, { now: 0 })
    dbQueryOne.mockClear()
    await cachedValuationTotals('k200', {}, { now: 0 })
    expect(dbQueryOne).not.toHaveBeenCalled()
    await cachedValuationTotals('k0', {}, { now: 0 })
    expect(dbQueryOne).toHaveBeenCalledTimes(1)
  })
})
