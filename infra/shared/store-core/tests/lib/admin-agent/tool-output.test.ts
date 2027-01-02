import { describe, expect, it } from 'vitest'
import { forModel } from '@/lib/admin-agent/tool-output'

describe('tool results for the model', () => {
  it('leaves empty fields out and keeps zero, false and empty lists', () => {
    expect(forModel('get_order', { a: null, b: '', c: {}, d: 0, e: false, f: [], g: { h: null, i: 'x' } }, 1000)).toBe('{"d":0,"e":false,"f":[],"g":{"i":"x"}}')
  })

  it('gives records of one shape as columns and rows', () => {
    const rows = [1, 2, 3].map(n => ({ id: `o${n}`, total: n, note: null, by: n === 2 ? null : 'A' }))
    expect(JSON.parse(forModel('run_sql_readonly', { rowCount: 3, rows }, 1000))).toEqual({
      rowCount: 3,
      rows: { columns: ['id', 'total', 'by'], rows: [['o1', 1, 'A'], ['o2', 2, null], ['o3', 3, 'A']] },
    })
    // Records with inner lists or different fields stay as they are.
    const mixed = [{ id: 1, items: [1] }, { id: 2, items: [2] }, { id: 3, items: [3] }]
    expect(JSON.parse(forModel('x', mixed, 1000))).toEqual(mixed)
  })

  it('leaves schemas and text alone, and cuts at the limit', () => {
    expect(forModel('describe_schema', { default: null }, 1000)).toBe('{"default":null}')
    expect(forModel('read_attachment', 'plain', 1000)).toBe('plain')
    expect(forModel('x', 'abcdef', 3)).toBe('abc… [truncated 3 chars]')
  })
})
