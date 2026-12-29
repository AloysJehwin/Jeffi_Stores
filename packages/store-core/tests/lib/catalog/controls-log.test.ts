import { describe, it, expect, vi } from 'vitest'
import { captureAfter, countChanged, restoreRow, restoreRows } from '@/lib/catalog/controls-log'

// A client that answers the state check with `state` (null: the row is gone) and records every statement.
function client(state: { at_after: boolean; at_before: boolean } | null = null) {
  return {
    query: vi.fn(async (sql: string, _p?: any[]) => {
      if (sql.includes('AS at_after')) return { rows: state ? [state] : [] }
      return { rows: [] }
    }),
  }
}
const updates = (db: ReturnType<typeof client>) => db.query.mock.calls.filter(([sql]) => sql.startsWith('UPDATE'))
const row = { id: 'p1', name: 'Drill', before: { base_price: '100.00', mrp: '118.00' }, after: { base_price: '110.00', mrp: '129.80' } }

describe('captureAfter', () => {
  it('keeps what each row holds once the change is written; a row captured twice gets the later capture as its after', async () => {
    const db = { query: vi.fn(async () => ({ rows: [{ id: 'p1', base_price: '110.00', mrp: '129.80' }, { id: 'p2', base_price: '50.00', mrp: '59.00' }] })) }
    const rows: any[] = [
      { id: 'p1', name: 'A', before: { base_price: '100.00', mrp: '118.00' } },
      { id: 'p2', name: 'B', before: { base_price: '45.00', mrp: '53.10' } },
      { id: 'p1', name: 'A', before: { base_price: '105.00', mrp: '123.90' } },
    ]
    await captureAfter(db, 'products', rows)
    expect(db.query.mock.calls[0]).toEqual(['SELECT t.id, t.base_price, t.mrp FROM products t WHERE t.id = ANY($1::uuid[])', [['p1', 'p2']]])
    expect(rows.map(r => r.after)).toEqual([
      { base_price: '105.00', mrp: '123.90' },
      { base_price: '50.00', mrp: '59.00' },
      { base_price: '110.00', mrp: '129.80' },
    ])
  })

  it('reads dates as text, as the snapshot does', async () => {
    const db = { query: vi.fn(async (_sql: string, _p?: any[]) => ({ rows: [] })) }
    await captureAfter(db, 'products', [{ id: 'p1', before: { launch_date: null } }])
    expect(db.query.mock.calls[0][0]).toContain('t.launch_date::text AS launch_date')
  })
})

describe('restoreRow', () => {
  it('puts a row back only while it still holds what the change wrote, all its fields at once', async () => {
    const db = client({ at_after: true, at_before: false })
    expect(await restoreRow(db, 'products', row)).toBe('restored')
    const [check, params] = db.query.mock.calls[0]
    expect(check).toContain('t.base_price IS NOT DISTINCT FROM a.base_price')
    expect(check).toContain('jsonb_populate_record(NULL::products')
    expect(check).toContain('FOR UPDATE OF t')
    expect(JSON.parse(params![0])).toMatchObject({ id: 'p1', after: row.after })
    expect(updates(db)).toHaveLength(1)
    expect(updates(db)[0][0]).toContain('SET base_price = b.base_price, mrp = b.mrp')
    expect(updates(db)[0][1]).toEqual(['p1', JSON.stringify(row.before)])
  })

  it('leaves a row changed since as it is', async () => {
    const db = client({ at_after: false, at_before: false })
    expect(await restoreRow(db, 'products', row)).toBe('changed')
    expect(updates(db)).toHaveLength(0)
  })

  it('counts a row already back, or gone, as done without writing', async () => {
    for (const state of [{ at_after: false, at_before: true }, null]) {
      const db = client(state)
      expect(await restoreRow(db, 'products', row)).toBe('already')
      expect(updates(db)).toHaveLength(0)
    }
  })

  it('writes an entry from before the check back as it is', async () => {
    const db = client()
    const { after: _, ...old } = row
    expect(await restoreRow(db, 'product_variants', old)).toBe('restored')
    expect(db.query.mock.calls).toEqual([['UPDATE product_variants SET base_price = $2, mrp = $3, updated_at = NOW() WHERE id = $1', ['p1', '100.00', '118.00']]])
  })

  it('refuses a column name that is not one', async () => {
    await expect(restoreRow(client(), 'products', { id: 'p1', before: { 'x = 1; --': 1 } })).rejects.toThrow()
  })

  it('restoreRows counts only the rows it put back', async () => {
    const db = client({ at_after: false, at_before: false })
    expect(await restoreRows(db, 'products', [row, row])).toBe(0)
  })
})

describe('countChanged', () => {
  it('counts the rows changed since and not back already, newest capture per row', async () => {
    const db = {
      query: vi.fn(async (sql: string, _p?: any[]) => (sql.startsWith('SELECT DISTINCT k') ? { rows: [{ k: 'base_price' }, { k: 'mrp' }] } : { rows: [{ n: 3 }] })),
    }
    expect(await countChanged(db, 'log-1', 'products', 'products')).toBe(3)
    const [sql, params] = db.query.mock.calls[1]
    expect(sql).toContain('DISTINCT ON (x.e->>\'id\')')
    expect(sql).toContain('NOT (')
    expect(params).toEqual(['log-1', 'products'])
  })

  it('is 0 for an entry whose rows kept no after', async () => {
    const db = { query: vi.fn(async () => ({ rows: [] })) }
    expect(await countChanged(db, 'log-1', 'products', 'products')).toBe(0)
    expect(db.query).toHaveBeenCalledTimes(1)
  })
})
