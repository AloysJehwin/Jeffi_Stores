import { describe, it, expect, vi } from 'vitest'
import { seedDefaultWarehouse } from '@controller/lib/provisioning/seed-warehouse'

function fakePool(existing: boolean) {
  const sql: string[] = []
  const params: unknown[][] = []
  const client = {
    query: vi.fn(async (q: string, p: unknown[] = []) => {
      sql.push(q.replace(/\s+/g, ' ').trim())
      params.push(p)
      if (q.includes('SELECT 1 FROM warehouses')) return { rows: existing ? [{ '?column?': 1 }] : [] }
      if (q.includes('INSERT INTO warehouses')) return { rows: [{ id: 'w-1' }] }
      return { rows: [] }
    }),
    release: vi.fn(),
  }
  return { pool: { connect: async () => client }, client, sql, params }
}

describe('seedDefaultWarehouse', () => {
  it('creates the default warehouse with its open shelf and Delhivery link', async () => {
    const { pool, client, sql, params } = fakePool(false)
    const r = await seedDefaultWarehouse(pool, { name: 'Acme Main', pincode: '600001', delhiveryName: 'acme-wh' })
    expect(r).toBe('created')
    const wh = sql.findIndex(q => q.startsWith('INSERT INTO warehouses'))
    expect(sql[wh]).toContain('true, true')
    expect(params[wh].slice(0, 2)).toEqual(['Acme Main', 'AM'])
    const shelf = sql.findIndex(q => q.startsWith('INSERT INTO shelf_locations'))
    expect(params[shelf]).toEqual(['w-1', 'AM-OPEN', true])
    const link = sql.findIndex(q => q.startsWith('INSERT INTO warehouse_provider_locations'))
    expect(params[link]).toEqual(['w-1', 'acme-wh'])
    expect(sql.at(-1)).toBe('COMMIT')
    expect(client.release).toHaveBeenCalled()
  })

  it('leaves out the Delhivery link when the pickup was not registered', async () => {
    const { pool, sql } = fakePool(false)
    await seedDefaultWarehouse(pool, { name: 'Acme', delhiveryName: null })
    expect(sql.some(q => q.includes('warehouse_provider_locations'))).toBe(false)
  })

  it('writes the country only for a store outside India', async () => {
    const india = fakePool(false)
    await seedDefaultWarehouse(india.pool, { name: 'Acme' })
    expect(india.sql.find(q => q.startsWith('INSERT INTO warehouses'))).not.toContain('country')
    const de = fakePool(false)
    await seedDefaultWarehouse(de.pool, { name: 'Acme', pincode: '10115', country: 'Germany' })
    const wh = de.sql.findIndex(q => q.startsWith('INSERT INTO warehouses'))
    expect(de.sql[wh]).toContain('contact_name, country, is_active')
    expect(de.params[wh]).toEqual(['Acme', 'ACME', null, '10115', null, null, 'Germany'])
  })

  it('keeps a restored store’s own warehouses', async () => {
    const { pool, sql } = fakePool(true)
    expect(await seedDefaultWarehouse(pool, { name: 'Acme' })).toBe('exists')
    expect(sql.some(q => q.startsWith('INSERT'))).toBe(false)
    expect(sql.at(-1)).toBe('ROLLBACK')
  })

  it('rolls back and releases on failure', async () => {
    const { pool, client } = fakePool(false)
    client.query
      .mockImplementationOnce(async () => ({ rows: [] }))
      .mockImplementationOnce(async () => ({ rows: [] }))
      .mockImplementationOnce(async () => {
        throw new Error('boom')
      })
    await expect(seedDefaultWarehouse(pool, { name: 'Acme' })).rejects.toThrow('boom')
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK')
    expect(client.release).toHaveBeenCalled()
  })
})
