import { describe, it, expect } from 'vitest'
import { arrangeColumns, cleanColumnChoice, encodeColumnChoice, MAX_COLUMN_ENTRIES, MAX_COLUMN_IDS } from '../src/client'
import { columnMeta, columnSorts, columnValuesQuery, listColumnsOf, withColumnSorts } from '../src/column-query'
import { exportQuery } from '../src/export'
import { defineFields } from '../src/client'
import type { ListColumn } from '../src/columns'
import type { FieldSql, FilterEntity } from '../src/types'

const FIELDS = defineFields({ status: { label: 'Status', type: 'multi-select' } })
type K = (typeof FIELDS)[number]['key']
const SQL: Record<K, FieldSql> = { status: { kind: 'enum', expr: 't.status' } }
const COLUMNS: ListColumn[] = [
  { key: 'city', sql: 't.city', format: 'text' },
  { key: 'shipped', label: 'shipped_at', sql: 't.shipped_at', format: 'datetime' },
  { key: 'by', sql: '(SELECT 1)', format: 'person', sort: false },
  { key: 'mode', sql: 't.mode', format: 'word', words: { cod: 'Cash on delivery', card: 'Card' } },
]
const entity: FilterEntity<K> = {
  key: 'things', scope: 's', noun: 'N', root: 'things', alias: 't', fields: FIELDS, sql: SQL,
  base: ['t.deleted_at IS NULL'],
  boundBase: [(ctx, bind) => `t.shop = ${bind(ctx.shop)}`],
  sorts: { city: 't.city_name' },
  columns: COLUMNS,
  export: { columns: [{ key: 'name', label: 'Name', sql: 't.name' }, { key: 'city', label: 'City', sql: 't.city' }], keyset: ['t.id'] },
}

describe('cleanColumnChoice', () => {
  it('keeps the known shape once each, and extras only the list offers', () => {
    const raw = ['name', '-total', '+city', '+nope', 'name', '-name', 'Bad Key', 7, '+city', 'x'.repeat(60)]
    expect(cleanColumnChoice(raw, new Set(['city']))).toEqual(['name', '-total', '+city'])
    expect(cleanColumnChoice('name', new Set())).toBeNull()
    expect(cleanColumnChoice(Array.from({ length: 90 }, (_, i) => `c${i}`), new Set())).toHaveLength(MAX_COLUMN_ENTRIES)
  })
})

describe('arrangeColumns', () => {
  const std = ['select', 'name', 'total', 'status', 'view']
  const fixed = new Set(['select', 'view'])

  it('is the standard set without a choice', () => {
    expect(arrangeColumns(std, null, fixed).map(c => c.key)).toEqual(std)
  })

  it('orders, hides and adds extras between the fixed edges', () => {
    const got = arrangeColumns(std, ['status', '+city', 'name', '-total'], fixed, new Set(['city']))
    expect(got).toEqual([
      { key: 'select', extra: false },
      { key: 'status', extra: false },
      { key: 'city', extra: true },
      { key: 'name', extra: false },
      { key: 'view', extra: false },
    ])
  })

  it('keeps a standard column the choice never named after the one it follows', () => {
    expect(arrangeColumns(std, ['status', 'name'], fixed).map(c => c.key)).toEqual(['select', 'status', 'name', 'total', 'view'])
  })

  it('leaves out an extra the list no longer offers', () => {
    expect(arrangeColumns(std, ['+gone', 'name'], fixed, new Set(['city'])).some(c => c.extra)).toBe(false)
  })
})

describe('encodeColumnChoice', () => {
  const std = ['name', 'total', 'status']
  const order = [...std.map(key => ({ key, extra: false })), { key: 'city', extra: true }]

  it('stores nothing for the standard set', () => {
    expect(encodeColumnChoice(order, new Set(std), std)).toBeNull()
  })

  it('stores hidden columns with a minus and ticked extras with a plus', () => {
    expect(encodeColumnChoice(order, new Set(['name', 'status', '+city']), std)).toEqual(['name', '-total', 'status', '+city'])
    const moved = [order[2], order[0], order[1]]
    expect(encodeColumnChoice(moved, new Set(std), std)).toEqual(['status', 'name', 'total'])
  })
})

describe('extra columns on the server', () => {
  it('tells the browser what each offers, by its heading word', () => {
    expect(columnMeta(entity as FilterEntity)).toEqual([
      { key: 'city', label: 'city', format: 'text', sortable: true },
      { key: 'shipped', label: 'shipped_at', format: 'datetime', sortable: true },
      { key: 'by', label: 'by', format: 'person', sortable: false },
      { key: 'mode', label: 'mode', format: 'word', sortable: true, words: { cod: 'Cash on delivery', card: 'Card' } },
    ])
    expect(listColumnsOf({ ...(entity as FilterEntity), branches: [{ key: 'a' } as never] })).toEqual([])
  })

  it('reads only the rows the list would show, the asked ids capped', () => {
    const ids = Array.from({ length: MAX_COLUMN_IDS + 5 }, (_, i) => `id${i}`)
    const q = columnValuesQuery(entity as FilterEntity, ['shipped', 'nope', 'city', 'city'], [...ids, 'x'.repeat(65)], { shop: 's1' })!
    expect(q.columns.map(c => c.key)).toEqual(['shipped', 'city'])
    expect(q.sql).toContain('(t.id)::text AS "__id"')
    expect(q.sql).toContain('(t.shipped_at) AS "c0", (t.city) AS "c1"')
    expect(q.sql).toContain('FROM things t')
    expect(q.sql).toContain('t.deleted_at IS NULL AND t.shop = $1 AND (t.id)::text = ANY($2::text[])')
    expect(q.params[0]).toBe('s1')
    expect(q.params[1]).toHaveLength(MAX_COLUMN_IDS)
    expect(columnValuesQuery(entity as FilterEntity, ['nope'], ['id1'])).toBeNull()
    expect(columnValuesQuery(entity as FilterEntity, ['city'], [])).toBeNull()
  })

  it('sorts by the sortable extras; the list’s own keys win', () => {
    expect(columnSorts(entity as FilterEntity)).toEqual({ city: 't.city', shipped: 't.shipped_at', mode: 't.mode' })
    const def = withColumnSorts({ sorts: { city: 't.city_name', name: 't.name' }, defaultSql: 't.id' }, entity as FilterEntity)
    expect(def.sorts).toEqual({ city: 't.city_name', shipped: 't.shipped_at', mode: 't.mode', name: 't.name' })
    expect(def.defaultSql).toBe('t.id')
  })

  it('exports an extra only when asked for, in words, never twice', () => {
    const plain = exportQuery(entity, {})!
    expect(plain.sql).not.toContain('t.shipped_at')
    const asked = exportQuery(entity, {}, { extra: ['shipped', 'city', 'mode', 'nope'] })!
    expect(asked.sql).toContain('(t.shipped_at) AS "shipped"')
    expect(asked.sql).toContain(`(CASE (t.mode)::text WHEN 'cod' THEN 'Cash on delivery' WHEN 'card' THEN 'Card' ELSE (t.mode)::text END) AS "mode"`)
    expect(asked.sql.match(/AS "city"/g)).toHaveLength(1)
    expect(asked.sql).not.toContain('nope')
  })
})
