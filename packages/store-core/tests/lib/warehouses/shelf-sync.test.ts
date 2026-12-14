import { describe, it, expect, vi, beforeEach } from 'vitest'

const { query, queryOne, queryMany, client } = vi.hoisted(() => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  client: { query: vi.fn() },
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/db', () => ({ query, queryOne, queryMany, withTransaction: (fn: (c: typeof client) => unknown) => fn(client) }))
vi.mock('@/lib/catalog/site-controls', () => ({ invalidateSiteControlsCache: vi.fn() }))
vi.mock('@/lib/warehouses/provider-sync', () => ({
  deactivateWarehouseAtProviders: vi.fn(async () => {}),
  setDefaultAtProviders: vi.fn(async () => {}),
  syncWarehouseToProviders: vi.fn(async () => []),
}))

import { createWarehouse, updateWarehouse, setWarehouseActive, removeWarehouse, listWarehouses, CODE_LOCKED } from '@/lib/warehouses/warehouses'
import { syncOpenShelf } from '@/lib/warehouses/open-shelf'

const wh = { id: 'w1', name: 'Main', code: 'MAIN', is_active: true, is_default: false }
const shelfCall = (verb: 'INSERT' | 'UPDATE') => client.query.mock.calls.find(c => String(c[0]).startsWith(`${verb} shelf_locations`) || String(c[0]).startsWith(`${verb} INTO shelf_locations`))
const whRow = (over: Record<string, unknown> = {}) => ({ ...wh, product_count: 0, open_order_count: 0, bin_count: 0, code_locked: false, ...over })

beforeEach(() => {
  for (const m of [query, queryOne, queryMany, client.query]) m.mockReset()
  client.query.mockImplementation(async (sql: string) => (/warehouses/.test(sql) && !/shelf_locations/.test(sql) ? { rows: [wh] } : { rows: [] }))
})

describe('createWarehouse', () => {
  it('makes the open shelf in the same transaction as the warehouse', async () => {
    queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ n: 1 })
    const r = await createWarehouse({ name: 'Main', code: 'main' })
    expect(r.ok).toBe(true)
    const sqls = client.query.mock.calls.map(c => String(c[0]))
    expect(sqls[0]).toMatch(/^\s*INSERT INTO warehouses/)
    expect(shelfCall('INSERT')?.[1]).toEqual(['w1', 'MAIN-OPEN', true])
  })

  it('refuses a taken code when the code must be exact', async () => {
    queryOne.mockResolvedValueOnce({ '?column?': 1 })
    const r = await createWarehouse({ name: 'Main', code: 'main' }, { exactCode: true })
    expect(r).toEqual({ ok: false, error: 'Warehouse code already exists', status: 409 })
    expect(client.query).not.toHaveBeenCalled()
  })
})

describe('updateWarehouse', () => {
  it('refuses a code change once bins or stock use the code', async () => {
    queryOne.mockResolvedValueOnce(wh).mockResolvedValueOnce({ locked: true })
    const r = await updateWarehouse('w1', { name: 'Renamed', code: 'NEW' })
    expect(r).toEqual({ ok: false, error: CODE_LOCKED, status: 409 })
    expect(client.query).not.toHaveBeenCalled()
  })

  it('recodes the open shelf when the code changes before any bin exists', async () => {
    queryOne.mockResolvedValueOnce(wh).mockResolvedValueOnce({ locked: false }).mockResolvedValueOnce(null).mockResolvedValueOnce({ ...wh, code: 'NEW' })
    client.query.mockImplementation(async (sql: string) => (/^UPDATE warehouses/.test(sql) ? { rows: [{ ...wh, code: 'NEW' }] } : { rows: [] }))
    const r = await updateWarehouse('w1', { code: 'new' })
    expect(r.ok).toBe(true)
    const upd = shelfCall('UPDATE')
    expect(upd?.[0]).toContain('display_code = $2')
    expect(upd?.[1]).toEqual(['w1', 'NEW-OPEN', true])
  })

  it('keeps the code when it is unchanged or blank, and still makes a missing open shelf', async () => {
    queryOne.mockResolvedValueOnce(wh).mockResolvedValueOnce(wh)
    await updateWarehouse('w1', { name: 'Renamed', code: 'main' })
    const upd = client.query.mock.calls.find(c => /^UPDATE warehouses/.test(String(c[0])))
    expect(upd?.[0]).not.toContain('code =')
    expect(shelfCall('UPDATE')?.[0]).not.toContain('display_code')
    expect(shelfCall('INSERT')?.[1]).toEqual(['w1', 'MAIN-OPEN', true])

    client.query.mockClear()
    queryOne.mockResolvedValueOnce(wh).mockResolvedValueOnce(wh)
    await updateWarehouse('w1', { code: '' })
    expect(client.query.mock.calls[0][0]).toMatch(/^SELECT \* FROM warehouses/)
    expect(queryOne).toHaveBeenCalledTimes(4)
  })
})

describe('setWarehouseActive', () => {
  it('takes the open shelf with it', async () => {
    queryOne.mockResolvedValueOnce(wh)
    await setWarehouseActive('w1', false)
    expect(client.query.mock.calls[0][1]).toEqual(['w1', false])
    expect(shelfCall('UPDATE')?.[1]).toEqual(['w1', false])
  })

  it('still refuses to deactivate the default', async () => {
    queryOne.mockResolvedValueOnce({ ...wh, is_default: true })
    const r = await setWarehouseActive('w1', false)
    expect(r.ok).toBe(false)
    expect(client.query).not.toHaveBeenCalled()
  })
})

describe('removeWarehouse', () => {
  const list = (row: Record<string, unknown>) => queryMany.mockResolvedValueOnce([row]).mockResolvedValueOnce([])

  it('counts only bins, not the open shelf', async () => {
    list(whRow())
    await listWarehouses()
    const sql = String(queryMany.mock.calls[0][0])
    expect(sql).toMatch(/AS bin_count/)
    expect(sql).toContain("NOT (sl.aisle_code = 'OPEN'")
    expect(sql).toMatch(/AS code_locked/)
  })

  it('removes a warehouse whose only location is its empty open shelf', async () => {
    list(whRow())
    expect((await removeWarehouse('w1')).ok).toBe(true)
    expect(query.mock.calls.some(c => /^DELETE FROM warehouses/.test(String(c[0])))).toBe(true)
  })

  it('refuses while bins remain', async () => {
    list(whRow({ bin_count: 2, code_locked: true }))
    expect(await removeWarehouse('w1')).toEqual({ ok: false, error: 'It still has 2 shelf locations', status: 409 })
  })

  it('refuses while the open shelf holds stock', async () => {
    list(whRow({ code_locked: true }))
    expect(await removeWarehouse('w1')).toEqual({ ok: false, error: 'It still holds stock on its open shelf', status: 409 })
    expect(query).not.toHaveBeenCalled()
  })
})

describe('syncOpenShelf', () => {
  it('only touches the active flag unless asked to recode', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) }
    await syncOpenShelf(db, { id: 'w1', code: 'MAIN', is_active: true })
    expect(db.query.mock.calls[0]).toEqual([expect.stringMatching(/SET is_active = \$2 WHERE/), ['w1', true]])
    expect(db.query.mock.calls[1][0]).toContain('WHERE NOT EXISTS')
  })
})
