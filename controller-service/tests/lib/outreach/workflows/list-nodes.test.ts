import { describe, expect, it } from 'vitest'
import { listAggregate, listCompare, listDedupe, listFilter, listFind, listLimit, listMerge, listSort, listSplitOut, toList } from '@controller/lib/outreach/workflows/nodes/lists'
import type { NodeContext } from '@controller/lib/outreach/workflows/nodes/types'

const NODE_EXECUTORS = {
  'list.filter': listFilter,
  'list.sort': listSort,
  'list.limit': listLimit,
  'list.dedupe': listDedupe,
  'list.aggregate': listAggregate,
  'list.split_out': listSplitOut,
  'list.merge': listMerge,
  'list.compare': listCompare,
  'list.find': listFind,
} as const

const run = async (type: keyof typeof NODE_EXECUTORS, config: Record<string, unknown>) => {
  const r = await NODE_EXECUTORS[type].execute({ config } as unknown as NodeContext)
  if (r.kind !== 'next') throw new Error(`${type} did not take an exit`)
  return r as { kind: 'next'; port: string; output: Record<string, any> }
}

const orders = [
  { id: 1, total: 900, city: 'Pune', lines: [{ sku: 'a' }, { sku: 'b' }] },
  { id: 2, total: 200, city: 'Pune', lines: [{ sku: 'c' }] },
  { id: 3, total: 700, city: 'Goa', lines: [] },
]

describe('toList', () => {
  it('takes an array or a JSON array in text, and refuses the rest', () => {
    expect(toList([1])).toEqual({ items: [1] })
    expect(toList('[1,2]')).toEqual({ items: [1, 2] })
    expect(toList('nope')).toEqual({ error: 'not_a_list' })
    expect(toList('[1,')).toEqual({ error: 'invalid_json' })
    expect(toList({})).toEqual({ error: 'not_a_list' })
    expect(toList(new Array(10_001).fill(0))).toEqual({ error: 'too_many_items' })
    expect(toList(['x'.repeat(1_000_001)])).toEqual({ error: 'list_too_large' })
  })
})

describe('list nodes', () => {
  it('filter keeps items meeting all (or any) conditions and reports the rest', async () => {
    const all = await run('list.filter', { items: orders, conditions: [{ field: 'total', op: 'gt', value: '500' }, { field: 'city', op: 'equals', value: 'pune' }] })
    expect(all.output).toMatchObject({ count: 1, removed: 2 })
    expect(all.output.items[0].id).toBe(1)
    const any = await run('list.filter', { items: JSON.stringify(orders), match: 'any', conditions: [{ field: 'total', op: 'lt', value: 300 }, { field: 'city', op: 'equals', value: 'Goa' }] })
    expect(any.output.items.map((o: any) => o.id)).toEqual([2, 3])
    expect((await run('list.filter', { items: orders, conditions: [] })).port).toBe('error')
    expect((await run('list.filter', { items: 'x', conditions: [{ field: 'a', op: 'equals' }] })).output.error).toBe('not_a_list')
  })

  it('filter understands existence, emptiness and contains', async () => {
    const f = (conditions: unknown[]) => run('list.filter', { items: orders, conditions }).then(r => r.output.items.map((o: any) => o.id))
    expect(await f([{ field: 'lines', op: 'empty' }])).toEqual([3])
    expect(await f([{ field: 'lines', op: 'not_empty' }])).toEqual([1, 2])
    expect(await f([{ field: 'missing', op: 'not_exists' }])).toEqual([1, 2, 3])
    expect(await f([{ field: 'city', op: 'contains', value: 'un' }])).toEqual([1, 2])
    expect(await f([{ field: 'city', op: 'starts_with', value: 'go' }])).toEqual([3])
  })

  it('sort orders by a field, numbers as numbers, empty values last', async () => {
    const asc = await run('list.sort', { items: [{ n: '10' }, { n: '9' }, {}, { n: 2 }], field: 'n' })
    expect(asc.output.items).toEqual([{ n: 2 }, { n: '9' }, { n: '10' }, {}])
    const desc = await run('list.sort', { items: [3, 1, 2], order: 'desc' })
    expect(desc.output.items).toEqual([3, 2, 1])
  })

  it('limit takes the first or last items after a skip, and refuses a bad count', async () => {
    expect((await run('list.limit', { items: [1, 2, 3, 4], count: 2 })).output.items).toEqual([1, 2])
    expect((await run('list.limit', { items: [1, 2, 3, 4], count: 2, from: 'last' })).output.items).toEqual([3, 4])
    expect((await run('list.limit', { items: [1, 2, 3, 4], count: 2, skip: 1 })).output.items).toEqual([2, 3])
    expect((await run('list.limit', { items: [1], count: -1 })).port).toBe('error')
  })

  it('dedupe keeps the first or last of each', async () => {
    const items = [{ c: 'a', n: 1 }, { c: 'b', n: 2 }, { c: 'a', n: 3 }]
    expect((await run('list.dedupe', { items, fields: ['c'] })).output.items.map((i: any) => i.n)).toEqual([1, 2])
    const last = await run('list.dedupe', { items, fields: ['c'], keep: 'last' })
    expect(last.output.items.map((i: any) => i.n)).toEqual([2, 3])
    expect(last.output.removed).toBe(1)
    expect((await run('list.dedupe', { items: [1, 1, 2] })).output.items).toEqual([1, 2])
  })

  it('aggregate counts and totals, overall or grouped', async () => {
    const overall = await run('list.aggregate', { items: orders, field: 'total' })
    expect(overall.output.stats).toEqual({ count: 3, sum: 1800, min: 200, max: 900, average: 600 })
    const grouped = await run('list.aggregate', { items: orders, field: 'total', groupBy: 'city' })
    expect(grouped.output.items).toEqual([
      { key: 'Pune', count: 2, sum: 1100, min: 200, max: 900, average: 550 },
      { key: 'Goa', count: 1, sum: 700, min: 700, max: 700, average: 700 },
    ])
    expect((await run('list.aggregate', { items: [] })).output.stats).toEqual({ count: 0 })
  })

  it('split_out turns a field with a list into the list, flattening a list of objects', async () => {
    expect((await run('list.split_out', { source: orders[0], field: 'lines' })).output.items).toEqual([{ sku: 'a' }, { sku: 'b' }])
    expect((await run('list.split_out', { source: orders, field: 'lines' })).output.count).toBe(3)
    expect((await run('list.split_out', { source: orders[0], field: 'city' })).output.error).toBe('field_is_not_a_list')
  })

  it('merge appends, matches by key (inner or left) or joins by position', async () => {
    const a = [{ id: 1, x: 'a' }, { id: 2, x: 'b' }]
    const b = [{ id: 2, y: 'B' }, { id: 3, y: 'C' }]
    expect((await run('list.merge', { a, b, mode: 'append' })).output.count).toBe(4)
    expect((await run('list.merge', { a, b, mode: 'inner', keyA: 'id' })).output.items).toEqual([{ id: 2, x: 'b', y: 'B' }])
    expect((await run('list.merge', { a, b, mode: 'left', keyA: 'id' })).output.items).toEqual([{ id: 1, x: 'a' }, { id: 2, x: 'b', y: 'B' }])
    expect((await run('list.merge', { a, b, mode: 'position' })).output.items).toEqual([{ id: 2, x: 'a', y: 'B' }, { id: 3, x: 'b', y: 'C' }])
    expect((await run('list.merge', { a, b, mode: 'inner' })).output.error).toBe('no_key')
  })

  it('compare finds what was added, removed and changed by key', async () => {
    const r = await run('list.compare', { before: [{ id: 1, v: 1 }, { id: 2, v: 1 }], after: [{ v: 2, id: 1 }, { id: 3, v: 1 }], key: 'id' })
    expect(r.output).toMatchObject({ added: [{ id: 3, v: 1 }], removed: [{ id: 2, v: 1 }], changed: [{ key: '1', before: { id: 1, v: 1 }, after: { v: 2, id: 1 } }], changes: 3 })
  })

  it('find takes found with the first match, else not_found', async () => {
    const hit = await run('list.find', { items: orders, conditions: [{ field: 'city', op: 'equals', value: 'Goa' }] })
    expect(hit).toMatchObject({ port: 'found', output: { index: 2, item: { id: 3 } } })
    expect((await run('list.find', { items: orders, conditions: [{ field: 'city', op: 'equals', value: 'Delhi' }] })).port).toBe('not_found')
  })
})
