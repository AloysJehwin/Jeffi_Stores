import { createHmac, createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { DATA_EXECUTORS } from '@controller/lib/outreach/workflows/items/nodes/data'
import { NodeError } from '@controller/lib/outreach/workflows/items/errors'
import type { Item, ItemsContext } from '@controller/lib/outreach/workflows/items/types'
import { fakeCtx, items } from './fake-ctx'

type Over = Partial<ItemsContext>

async function outputs(type: string, config: Record<string, unknown>, input: Item[] | Item[][], over: Over = {}): Promise<Item[][]> {
  const r = await DATA_EXECUTORS[type].run(fakeCtx(type, config, input, over))
  if (r.kind !== 'output') throw new Error('expected output')
  return r.outputs
}
const first = async (type: string, config: Record<string, unknown>, input: Item[] | Item[][], over: Over = {}) => (await outputs(type, config, input, over))[0]
const jsons = (xs: Item[]) => xs.map(x => x.json)
/** A ctx whose named parameters differ per item (stands in for expressions such as {{ $json.id }}). */
function perItem(type: string, config: Record<string, unknown>, input: Item[], vary: Record<string, (i: number) => unknown>, over: Over = {}): ItemsContext {
  const base = fakeCtx(type, config, input, over)
  return { ...base, param: ((name: string, i = 0, fb?: unknown) => (vary[name] ? vary[name](i) : base.param(name, i, fb))) as ItemsContext['param'] }
}
const rejects = (p: Promise<unknown>, msg?: string | RegExp) => (msg ? expect(p).rejects.toThrow(msg) : expect(p).rejects.toBeInstanceOf(NodeError))

describe('core.set', () => {
  const run = (config: Record<string, unknown>, ...rows: Record<string, unknown>[]) => first('core.set', config, items(...rows))

  it('sets typed fields and keeps the others', async () => {
    const out = await run(
      { mode: 'manual', includeOtherFields: true, assignments: { assignments: [{ name: 'n', value: '5', type: 'number' }, { name: 'flag', value: 'TRUE', type: 'boolean' }, { name: 's', value: 7, type: 'string' }] } },
      { keep: 1 },
    )
    expect(jsons(out)).toEqual([{ keep: 1, n: 5, flag: true, s: '7' }])
    expect(out[0].pairedItem).toEqual({ item: 0 })
  })

  it('drops other fields by default', async () => {
    const out = await run({ mode: 'manual', assignments: { assignments: [{ name: 'a', value: 1, type: 'number' }] } }, { gone: true })
    expect(jsons(out)).toEqual([{ a: 1 }])
  })

  it('converts array and object values from JSON text', async () => {
    const out = await run({ mode: 'manual', assignments: { assignments: [{ name: 'l', value: '[1,2]', type: 'array' }, { name: 'o', value: '{"x":1}', type: 'object' }] } }, {})
    expect(jsons(out)).toEqual([{ l: [1, 2], o: { x: 1 } }])
  })

  it('builds nested objects from dotted names, unless dot notation is off', async () => {
    const cfg = { mode: 'manual', assignments: { assignments: [{ name: 'a.b', value: 'x', type: 'string' }] } }
    expect(jsons(await run(cfg, {}))).toEqual([{ a: { b: 'x' } }])
    expect(jsons(await run({ ...cfg, options: { dotNotation: false } }, {}))).toEqual([{ 'a.b': 'x' }])
  })

  it('fails on a conversion error unless told to ignore it', async () => {
    const cfg = { mode: 'manual', assignments: { assignments: [{ name: 'n', value: 'abc', type: 'number' }] } }
    await rejects(run(cfg, {}))
    expect(jsons(await run({ ...cfg, options: { ignoreConversionErrors: true } }, {}))).toEqual([{ n: 'abc' }])
  })

  it('raw mode takes a JSON string or object', async () => {
    expect(jsons(await run({ mode: 'raw', jsonOutput: '{"z":1}' }, { a: 1 }))).toEqual([{ z: 1 }])
    expect(jsons(await run({ mode: 'raw', jsonOutput: { z: 2 }, includeOtherFields: true }, { a: 1 }))).toEqual([{ a: 1, z: 2 }])
    await rejects(run({ mode: 'raw', jsonOutput: 'nope' }, {}), /JSON/)
    await rejects(run({ mode: 'raw', jsonOutput: '[1]' }, {}), /object/)
  })

  it('duplicates items', async () => {
    const out = await run({ mode: 'manual', duplicateItem: true, duplicateCount: 2, assignments: { assignments: [] }, includeOtherFields: true }, { a: 1 })
    expect(out).toHaveLength(3)
    expect(out.map(o => o.pairedItem)).toEqual([{ item: 0 }, { item: 0 }, { item: 0 }])
  })

  it('includes selected or all-except fields', async () => {
    const row = { a: 1, b: 2, c: { d: 3 } }
    const base = { mode: 'manual', includeOtherFields: true, assignments: { assignments: [] } }
    expect(jsons(await run({ ...base, include: 'selected', includeFields: 'a, c.d' }, row))).toEqual([{ a: 1, c: { d: 3 } }])
    expect(jsons(await run({ ...base, include: 'except', excludeFields: 'b' }, row))).toEqual([{ a: 1, c: { d: 3 } }])
  })

  it('keeps or strips binary data', async () => {
    const withBin: Item[] = [{ json: { a: 1 }, binary: { data: { mimeType: 'text/plain', data: 'aGk=' } } }]
    const cfg = { mode: 'manual', assignments: { assignments: [] } }
    expect((await first('core.set', cfg, withBin))[0].binary).toBeDefined()
    expect((await first('core.set', { ...cfg, options: { stripBinary: true } }, withBin))[0].binary).toBeUndefined()
    expect((await first('core.set', { ...cfg, options: { includeBinary: false } }, withBin))[0].binary).toBeUndefined()
  })
})

describe('core.renameKeys', () => {
  it('renames keys, including nested ones', async () => {
    const out = await first('core.renameKeys', { keys: { key: [{ currentKey: 'a', newKey: 'b' }, { currentKey: 'x.y', newKey: 'z' }, { currentKey: 'missing', newKey: 'q' }] } }, items({ a: 1, x: { y: 2 } }))
    expect(jsons(out)).toEqual([{ b: 1, x: {}, z: 2 }])
  })

  it('renames by regular expression, to a depth', async () => {
    const row = { user_id: 1, nested: { user_x: 2 } }
    const cfg = (options: Record<string, unknown>) => ({ additionalOptions: { regexReplacement: { replacements: [{ searchRegex: '^user_', replaceRegex: '', options }] } } })
    expect(jsons(await first('core.renameKeys', cfg({ depth: 0 }), items(row)))).toEqual([{ id: 1, nested: { user_x: 2 } }])
    expect(jsons(await first('core.renameKeys', cfg({ depth: -1 }), items(row)))).toEqual([{ id: 1, nested: { x: 2 } }])
  })

  it('honours case insensitivity and capture groups', async () => {
    const cfg = (ci: boolean) => ({ additionalOptions: { regexReplacement: { replacements: [{ searchRegex: '^(name)', replaceRegex: 'my_$1', options: { caseInsensitive: ci } }] } } })
    expect(jsons(await first('core.renameKeys', cfg(false), items({ Name: 1 })))).toEqual([{ Name: 1 }])
    expect(jsons(await first('core.renameKeys', cfg(true), items({ Name: 1 })))).toEqual([{ my_Name: 1 }])
  })

  it('rejects a bad expression', async () => {
    await rejects(first('core.renameKeys', { additionalOptions: { regexReplacement: { replacements: [{ searchRegex: '(' }] } } }, items({ a: 1 })))
  })
})

describe('core.splitOut', () => {
  it('turns a list into one item per entry', async () => {
    const out = await first('core.splitOut', { fieldToSplitOut: 'tags' }, items({ id: 1, tags: ['a', 'b'] }))
    expect(jsons(out)).toEqual([{ tags: 'a' }, { tags: 'b' }])
    expect(out[1].pairedItem).toEqual({ item: 0 })
  })

  it('splits an object into its values', async () => {
    expect(jsons(await first('core.splitOut', { fieldToSplitOut: 'o' }, items({ o: { x: 1, y: 2 } })))).toEqual([{ o: 1 }, { o: 2 }])
  })

  it('carries other fields: all or selected', async () => {
    const row = { id: 1, name: 'n', tags: ['a', 'b'] }
    expect(jsons(await first('core.splitOut', { fieldToSplitOut: 'tags', include: 'allOtherFields' }, items(row)))).toEqual([{ id: 1, name: 'n', tags: 'a' }, { id: 1, name: 'n', tags: 'b' }])
    expect(jsons(await first('core.splitOut', { fieldToSplitOut: 'tags', include: 'selectedOtherFields', fieldsToInclude: 'id' }, items(row)))).toEqual([{ id: 1, tags: 'a' }, { id: 1, tags: 'b' }])
  })

  it('names the destination and zips several fields', async () => {
    const row = { a: [1, 2], b: ['x', 'y'] }
    expect(jsons(await first('core.splitOut', { fieldToSplitOut: 'a', options: { destinationFieldName: 'n' } }, items(row)))).toEqual([{ n: 1 }, { n: 2 }])
    expect(jsons(await first('core.splitOut', { fieldToSplitOut: 'a, b' }, items(row)))).toEqual([{ a: 1, b: 'x' }, { a: 2, b: 'y' }])
  })

  it('reads dotted paths unless disabled', async () => {
    expect(jsons(await first('core.splitOut', { fieldToSplitOut: 'x.l' }, items({ x: { l: [1, 2] } })))).toEqual([{ x: { l: 1 } }, { x: { l: 2 } }])
    expect(jsons(await first('core.splitOut', { fieldToSplitOut: 'x.l', options: { disableDotNotation: true } }, items({ 'x.l': [1] })))).toEqual([{ 'x.l': 1 }])
  })

  it('keeps binary on request', async () => {
    const inp: Item[] = [{ json: { l: [1] }, binary: { data: { mimeType: 'a/b' } } }]
    expect((await first('core.splitOut', { fieldToSplitOut: 'l', options: { includeBinary: true } }, inp))[0].binary).toBeDefined()
    expect((await first('core.splitOut', { fieldToSplitOut: 'l' }, inp))[0].binary).toBeUndefined()
  })

  it('names a missing field', async () => {
    await rejects(first('core.splitOut', { fieldToSplitOut: 'nope' }, items({ a: 1 })), /nope/)
  })
})

describe('core.aggregate', () => {
  const rows = items({ id: 1, n: 'a', l: [1, 2] }, { id: 2, n: 'b', l: [2, 3] }, { id: 2, n: 'c' })

  it('collects individual fields, with rename', async () => {
    const out = await first('core.aggregate', { aggregate: 'aggregateIndividualFields', fieldsToAggregate: { fieldToAggregate: [{ fieldToAggregate: 'id' }, { fieldToAggregate: 'n', renameField: true, outputFieldName: 'names' }] } }, rows)
    expect(jsons(out)).toEqual([{ id: [1, 2, 2], names: ['a', 'b', 'c'] }])
    expect(out[0].pairedItem).toEqual([{ item: 0 }, { item: 1 }, { item: 2 }])
  })

  it('merges lists, keeps only unique values and optionally missing ones', async () => {
    const cfg = { aggregate: 'aggregateIndividualFields', fieldsToAggregate: { fieldToAggregate: [{ fieldToAggregate: 'l' }] } }
    expect(jsons(await first('core.aggregate', { ...cfg, options: { mergeLists: true } }, rows))).toEqual([{ l: [1, 2, 2, 3] }])
    expect(jsons(await first('core.aggregate', { ...cfg, options: { mergeLists: true, keepOnlyUnique: true } }, rows))).toEqual([{ l: [1, 2, 3] }])
    expect(jsons(await first('core.aggregate', { ...cfg, options: { keepMissing: true } }, rows))[0].l).toEqual([[1, 2], [2, 3], null])
  })

  it('reaches nested fields and fails on a field nobody has', async () => {
    expect(jsons(await first('core.aggregate', { aggregate: 'aggregateIndividualFields', fieldsToAggregate: { fieldToAggregate: [{ fieldToAggregate: 'a.b' }] } }, items({ a: { b: 1 } }, { a: { b: 2 } })))).toEqual([{ a: { b: [1, 2] } }])
    await rejects(first('core.aggregate', { aggregate: 'aggregateIndividualFields', fieldsToAggregate: { fieldToAggregate: [{ fieldToAggregate: 'zz' }] } }, rows), /zz/)
  })

  it('aggregates whole items: all, specified or all except', async () => {
    const all = await first('core.aggregate', { aggregate: 'aggregateAllItemData', destinationFieldName: 'rows' }, rows)
    expect((all[0].json.rows as unknown[]).length).toBe(3)
    expect((await first('core.aggregate', { aggregate: 'aggregateAllItemData', include: 'specifiedFields', fieldsToInclude: 'id' }, rows))[0].json).toEqual({ data: [{ id: 1 }, { id: 2 }, { id: 2 }] })
    expect((await first('core.aggregate', { aggregate: 'aggregateAllItemData', include: 'allFieldsExcept', fieldsToExclude: 'l, n' }, rows))[0].json).toEqual({ data: [{ id: 1 }, { id: 2 }, { id: 2 }] })
  })

  it('includes binaries on request', async () => {
    const inp: Item[] = [{ json: {}, binary: { data: { mimeType: 'a/b' } } }, { json: {}, binary: { data: { mimeType: 'c/d' } } }]
    const out = await first('core.aggregate', { aggregate: 'aggregateAllItemData', options: { includeBinaries: true } }, inp)
    expect(Object.keys(out[0].binary ?? {})).toEqual(['data', 'data_1'])
  })
})

describe('core.summarize', () => {
  const rows = items({ cat: 'a', amount: 1, name: 'x' }, { cat: 'a', amount: 2, name: 'y' }, { cat: 'b', amount: 5, name: 'x' }, { cat: 'b', amount: '', name: '' })
  const sum = (values: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ fieldsToSummarize: { values }, ...extra })

  it('computes every aggregation over all items', async () => {
    const out = await first('core.summarize', sum([
      { aggregation: 'sum', field: 'amount' },
      { aggregation: 'average', field: 'amount' },
      { aggregation: 'min', field: 'amount' },
      { aggregation: 'max', field: 'amount' },
      { aggregation: 'count', field: 'amount' },
      { aggregation: 'countUnique', field: 'name' },
      { aggregation: 'append', field: 'name' },
      { aggregation: 'concatenate', field: 'name', separateBy: ', ' },
    ]), rows)
    expect(jsons(out)).toEqual([{ sum_amount: 8, average_amount: 8 / 3, min_amount: 1, max_amount: 5, count_amount: 3, unique_count_name: 2, appended_name: ['x', 'y', 'x'], concatenated_name: 'x, y, x' }])
    expect(out[0].pairedItem).toHaveLength(4)
  })

  it('includes empty values on request and supports other separators', async () => {
    const out = await first('core.summarize', sum([{ aggregation: 'append', field: 'name', includeEmpty: true }, { aggregation: 'concatenate', field: 'name', separateBy: 'other', customSeparator: '|', includeEmpty: true }]), rows)
    expect(out[0].json.appended_name).toEqual(['x', 'y', 'x', ''])
    expect(out[0].json.concatenated_name).toBe('x|y|x|')
    const nl = await first('core.summarize', sum([{ aggregation: 'concatenate', field: 'name', separateBy: '\n' }]), rows)
    expect(nl[0].json.concatenated_name).toBe('x\ny\nx')
  })

  it('splits by fields into separate items', async () => {
    const out = await first('core.summarize', sum([{ aggregation: 'sum', field: 'amount' }], { fieldsToSplitBy: 'cat' }), rows)
    expect(jsons(out)).toEqual([{ cat: 'a', sum_amount: 3 }, { cat: 'b', sum_amount: 5 }])
    expect(out[0].pairedItem).toEqual([{ item: 0 }, { item: 1 }])
  })

  it('puts every split in one item', async () => {
    const out = await first('core.summarize', sum([{ aggregation: 'sum', field: 'amount' }], { fieldsToSplitBy: 'cat', options: { outputFormat: 'singleItem' } }), rows)
    expect(jsons(out)).toEqual([{ cat: { a: { sum_amount: 3 }, b: { sum_amount: 5 } } }])
  })

  it('skips items with empty split fields on request', async () => {
    const inp = items({ cat: 'a', v: 1 }, { cat: '', v: 2 })
    expect(jsons(await first('core.summarize', sum([{ aggregation: 'sum', field: 'v' }], { fieldsToSplitBy: 'cat', options: { skipEmptySplitFields: true } }), inp))).toEqual([{ cat: 'a', sum_v: 1 }])
    expect(jsons(await first('core.summarize', sum([{ aggregation: 'sum', field: 'v' }], { fieldsToSplitBy: 'cat' }), inp))).toHaveLength(2)
  })

  it('handles a field no item has', async () => {
    await rejects(first('core.summarize', sum([{ aggregation: 'sum', field: 'nope' }]), rows), /nope/)
    expect(jsons(await first('core.summarize', sum([{ aggregation: 'sum', field: 'nope' }, { aggregation: 'count', field: 'nope' }], { options: { continueIfFieldNotFound: true } }), rows))).toEqual([{ sum_nope: 0, count_nope: 0 }])
  })

  it('reaches nested fields, and treats dotted names as keys when disabled', async () => {
    expect(jsons(await first('core.summarize', sum([{ aggregation: 'sum', field: 'a.b' }]), items({ a: { b: 1 } }, { a: { b: 2 } })))).toEqual([{ 'sum_a.b': 3 }])
    expect(jsons(await first('core.summarize', sum([{ aggregation: 'sum', field: 'a.b' }], { options: { disableDotNotation: true } }), items({ 'a.b': 4 })))).toEqual([{ 'sum_a.b': 4 }])
  })
})

describe('core.sort', () => {
  const sortBy = (rows: Record<string, unknown>[], fields: { fieldName: string; order?: string }[], options: Record<string, unknown> = {}) =>
    first('core.sort', { type: 'simple', sortFieldsUi: { sortField: fields }, options }, items(...rows))

  it('sorts ascending and descending', async () => {
    const rows = [{ v: 3 }, { v: 1 }, { v: 2 }]
    expect((await sortBy(rows, [{ fieldName: 'v', order: 'ascending' }])).map(i => i.json.v)).toEqual([1, 2, 3])
    const desc = await sortBy(rows, [{ fieldName: 'v', order: 'descending' }])
    expect(desc.map(i => i.json.v)).toEqual([3, 2, 1])
    expect(desc.map(i => (i.pairedItem as { item: number }).item)).toEqual([0, 2, 1])
  })

  it('puts numbers before strings and missing values last', async () => {
    const rows = [{ v: 'b' }, { v: 2 }, {}, { v: 'a' }, { v: 1 }]
    expect((await sortBy(rows, [{ fieldName: 'v' }])).map(i => i.json.v)).toEqual([1, 2, 'a', 'b', undefined])
    expect((await sortBy(rows, [{ fieldName: 'v', order: 'descending' }])).map(i => i.json.v)).toEqual(['b', 'a', 2, 1, undefined])
  })

  it('sorts by several fields and nested paths', async () => {
    const rows = [{ a: 1, b: { c: 2 } }, { a: 1, b: { c: 1 } }, { a: 0, b: { c: 9 } }]
    expect((await sortBy(rows, [{ fieldName: 'a' }, { fieldName: 'b.c' }])).map(i => i.json.b)).toEqual([{ c: 9 }, { c: 1 }, { c: 2 }])
    expect((await sortBy([{ 'a.b': 2 }, { 'a.b': 1 }], [{ fieldName: 'a.b' }], { disableDotNotation: true })).map(i => i.json['a.b'])).toEqual([1, 2])
  })

  it('sorts at random without losing items', async () => {
    const out = await first('core.sort', { type: 'random' }, items(...Array.from({ length: 20 }, (_, i) => ({ i }))))
    expect(out.map(i => i.json.i).sort((a, b) => (a as number) - (b as number))).toEqual(Array.from({ length: 20 }, (_, i) => i))
  })

  it('refuses code and an empty field list', async () => {
    await rejects(first('core.sort', { type: 'code', code: 'return 0' }, items({ a: 1 })), /Code node/)
    await rejects(first('core.sort', { type: 'simple', sortFieldsUi: { sortField: [] } }, items({ a: 1 })))
  })
})

describe('core.limit', () => {
  const rows = items({ i: 1 }, { i: 2 }, { i: 3 })
  it('keeps the first or last items', async () => {
    expect(jsons(await first('core.limit', { maxItems: 2, keep: 'firstItems' }, rows))).toEqual([{ i: 1 }, { i: 2 }])
    const last = await first('core.limit', { maxItems: 2, keep: 'lastItems' }, rows)
    expect(jsons(last)).toEqual([{ i: 2 }, { i: 3 }])
    expect(last.map(l => l.pairedItem)).toEqual([{ item: 1 }, { item: 2 }])
  })
  it('defaults to one item and tolerates a big limit', async () => {
    expect(jsons(await first('core.limit', {}, rows))).toEqual([{ i: 1 }])
    expect(await first('core.limit', { maxItems: 50, keep: 'lastItems' }, rows)).toHaveLength(3)
  })
})

describe('core.removeDuplicates', () => {
  const rows = items({ id: 1, n: 'a', t: 1 }, { id: 1, n: 'a', t: 2 }, { id: 1, n: 'a', t: 1 }, { id: 2, n: 'b', t: 1 })

  it('removes items equal in every field', async () => {
    const out = await first('core.removeDuplicates', { operation: 'removeDuplicateInputItems', compare: 'allFields' }, rows)
    expect(jsons(out)).toEqual([{ id: 1, n: 'a', t: 1 }, { id: 1, n: 'a', t: 2 }, { id: 2, n: 'b', t: 1 }])
  })

  it('ignores key order', async () => {
    expect(await first('core.removeDuplicates', { operation: 'removeDuplicateInputItems', compare: 'allFields' }, items({ a: 1, b: 2 }, { b: 2, a: 1 }))).toHaveLength(1)
  })

  it('compares all fields except some', async () => {
    const out = await first('core.removeDuplicates', { operation: 'removeDuplicateInputItems', compare: 'allFieldsExcept', fieldsToExclude: 't' }, rows)
    expect(jsons(out)).toEqual([{ id: 1, n: 'a', t: 1 }, { id: 2, n: 'b', t: 1 }])
  })

  it('compares selected fields, optionally dropping the rest', async () => {
    const cfg = { operation: 'removeDuplicateInputItems', compare: 'selectedFields', fieldsToCompare: 'id' }
    expect(jsons(await first('core.removeDuplicates', cfg, rows))).toEqual([{ id: 1, n: 'a', t: 1 }, { id: 2, n: 'b', t: 1 }])
    expect(jsons(await first('core.removeDuplicates', { ...cfg, options: { removeOtherFields: true } }, rows))).toEqual([{ id: 1 }, { id: 2 }])
    await rejects(first('core.removeDuplicates', { ...cfg, fieldsToCompare: 'zz' }, rows), /zz/)
  })

  it('compares nested paths unless dot notation is off', async () => {
    const cfg = { operation: 'removeDuplicateInputItems', compare: 'selectedFields', fieldsToCompare: 'a.b' }
    expect(await first('core.removeDuplicates', cfg, items({ a: { b: 1 } }, { a: { b: 1 } }))).toHaveLength(1)
    expect(await first('core.removeDuplicates', { ...cfg, options: { disableDotNotation: true } }, items({ 'a.b': 1 }, { 'a.b': 2 }))).toHaveLength(2)
  })

  describe('across executions', () => {
    const cfg = (extra: Record<string, unknown>) => ({ operation: 'removeItemsRepeatedWithinPreviousExecutions', ...extra })
    async function twoRuns(config: Record<string, unknown>, vary: (field: string) => Record<string, (i: number) => unknown>, a: Item[], b: Item[]) {
      const c1 = perItem('core.removeDuplicates', config, a, vary('a'))
      const r1 = await DATA_EXECUTORS['core.removeDuplicates'].run(c1)
      const c2 = perItem('core.removeDuplicates', config, b, vary('b'), { helpers: c1.helpers })
      const r2 = await DATA_EXECUTORS['core.removeDuplicates'].run(c2)
      return [r1, r2].map(r => (r.kind === 'output' ? r.outputs[0].map(i => i.json.id) : []))
    }

    it('drops values already seen', async () => {
      const a = items({ id: 'x' }, { id: 'y' }, { id: 'x' })
      const b = items({ id: 'y' }, { id: 'z' })
      const [r1, r2] = await twoRuns(cfg({ logic: 'removeItemsWithAlreadySeenKeyValues' }), f => ({ dedupeValue: i => (f === 'a' ? a : b)[i].json.id }), a, b)
      expect(r1).toEqual(['x', 'y'])
      expect(r2).toEqual(['z'])
    })

    it('forgets the oldest values past the history size', async () => {
      const a = items({ id: 1 }, { id: 2 }, { id: 3 })
      const b = items({ id: 1 }, { id: 3 })
      const [r1, r2] = await twoRuns(cfg({ logic: 'removeItemsWithAlreadySeenKeyValues', options: { historySize: 2 } }), f => ({ dedupeValue: i => (f === 'a' ? a : b)[i].json.id }), a, b)
      expect(r1).toEqual([1, 2, 3])
      expect(r2).toEqual([1])
    })

    it('keeps values above the stored maximum', async () => {
      const a = items({ id: 1 }, { id: 5 }, { id: 3 })
      const b = items({ id: 4 }, { id: 6 })
      const [r1, r2] = await twoRuns(cfg({ logic: 'removeItemsUpToStoredIncrementalKey' }), f => ({ incrementalDedupeValue: i => (f === 'a' ? a : b)[i].json.id }), a, b)
      expect(r1).toEqual([1, 5, 3])
      expect(r2).toEqual([6])
    })

    it('keeps dates later than the stored latest', async () => {
      const a = items({ id: 1, d: '2026-01-01' }, { id: 2, d: '2026-03-01' })
      const b = items({ id: 3, d: '2026-02-01' }, { id: 4, d: '2026-04-01' })
      const [r1, r2] = await twoRuns(cfg({ logic: 'removeItemsUpToStoredDate' }), f => ({ dateDedupeValue: i => (f === 'a' ? a : b)[i].json.d }), a, b)
      expect(r1).toEqual([1, 2])
      expect(r2).toEqual([4])
    })

    it('clears the history and passes items through', async () => {
      const a = items({ id: 'x' })
      const c1 = perItem('core.removeDuplicates', cfg({ logic: 'removeItemsWithAlreadySeenKeyValues' }), a, { dedupeValue: () => 'x' })
      await DATA_EXECUTORS['core.removeDuplicates'].run(c1)
      const clear = fakeCtx('core.removeDuplicates', { operation: 'clearDeduplicationHistory' }, a, { helpers: c1.helpers })
      const cleared = await DATA_EXECUTORS['core.removeDuplicates'].run(clear)
      expect(cleared.kind === 'output' && cleared.outputs[0]).toEqual(a)
      const c3 = perItem('core.removeDuplicates', cfg({ logic: 'removeItemsWithAlreadySeenKeyValues' }), a, { dedupeValue: () => 'x' }, { helpers: c1.helpers })
      const again = await DATA_EXECUTORS['core.removeDuplicates'].run(c3)
      expect(again.kind === 'output' && again.outputs[0]).toHaveLength(1)
    })

    it('rejects a non-number for the incremental key', async () => {
      const c = perItem('core.removeDuplicates', cfg({ logic: 'removeItemsUpToStoredIncrementalKey' }), items({ id: 1 }), { incrementalDedupeValue: () => 'abc' })
      await rejects(DATA_EXECUTORS['core.removeDuplicates'].run(c))
    })
  })
})

describe('core.compareDatasets', () => {
  const A = items({ id: 1, n: 'a' }, { id: 2, n: 'b' }, { id: 3, n: 'c' })
  const B = items({ id: 1, n: 'a' }, { id: 2, n: 'B' }, { id: 4, n: 'd' })
  const cfg = (extra: Record<string, unknown> = {}) => ({ mergeByFields: { values: [{ field1: 'id', field2: 'id' }] }, ...extra })

  it('splits items into the four outputs', async () => {
    const [aOnly, same, different, bOnly] = await outputs('core.compareDatasets', cfg(), [A, B])
    expect(jsons(aOnly)).toEqual([{ id: 3, n: 'c' }])
    expect(jsons(same)).toEqual([{ keys: { id: 1 }, same: { id: 1, n: 'a' }, different: {} }])
    expect(jsons(different)).toEqual([{ keys: { id: 2 }, same: { id: 2 }, different: { n: { inputA: 'b', inputB: 'B' } } }])
    expect(jsons(bOnly)).toEqual([{ id: 4, n: 'd' }])
    expect(different[0].pairedItem).toEqual([{ item: 1, input: 0 }, { item: 1, input: 1 }])
    expect(bOnly[0].pairedItem).toEqual({ item: 2, input: 1 })
  })

  it('resolves differences to one side or a mix', async () => {
    const diff = async (extra: Record<string, unknown>) => jsons((await outputs('core.compareDatasets', cfg(extra), [A, B]))[2])
    expect(await diff({ resolve: 'preferInput1' })).toEqual([{ id: 2, n: 'b' }])
    expect(await diff({ resolve: 'preferInput2' })).toEqual([{ id: 2, n: 'B' }])
    expect(await diff({ resolve: 'mix', preferWhenMix: 'input1', exceptWhenMix: 'n' })).toEqual([{ id: 2, n: 'B' }])
    expect(await diff({ resolve: 'mix', preferWhenMix: 'input2', exceptWhenMix: 'n' })).toEqual([{ id: 2, n: 'b' }])
  })

  it('matches on different field names and several fields', async () => {
    const out = await outputs('core.compareDatasets', { mergeByFields: { values: [{ field1: 'id', field2: 'ref' }, { field1: 'n', field2: 'name' }] } }, [items({ id: 1, n: 'a' }, { id: 2, n: 'x' }), items({ ref: 1, name: 'a' }, { ref: 2, name: 'y' })])
    expect(out[1].length + out[2].length).toBe(1)
    expect(out[0]).toHaveLength(1)
    expect(out[3]).toHaveLength(1)
  })

  it('compares fuzzily on request', async () => {
    const a = items({ id: 1 })
    const b = items({ id: '1' })
    expect((await outputs('core.compareDatasets', cfg(), [a, b]))[1]).toHaveLength(0)
    expect((await outputs('core.compareDatasets', cfg({ options: { fuzzyCompare: true } }), [a, b]))[1]).toHaveLength(1)
  })

  it('skips fields and handles multiple matches', async () => {
    const out = await outputs('core.compareDatasets', cfg({ options: { skipFields: 'n' } }), [A, B])
    expect(out[1]).toHaveLength(2)
    expect(out[2]).toHaveLength(0)
    const a = items({ id: 1, n: 'a' })
    const b = items({ id: 1, n: 'a' }, { id: 1, n: 'z' })
    expect((await outputs('core.compareDatasets', cfg({ options: { multipleMatches: 'first' } }), [a, b]))[1]).toHaveLength(1)
    const all = await outputs('core.compareDatasets', cfg({ options: { multipleMatches: 'all' } }), [a, b])
    expect(all[1]).toHaveLength(1)
    expect(all[2]).toHaveLength(1)
  })

  it('reads nested keys unless dot notation is off', async () => {
    const a = items({ k: { id: 1 } })
    const b = items({ k: { id: 1 } })
    const nested = { mergeByFields: { values: [{ field1: 'k.id', field2: 'k.id' }] } }
    expect((await outputs('core.compareDatasets', nested, [a, b]))[1]).toHaveLength(1)
    expect((await outputs('core.compareDatasets', { ...nested, options: { disableDotNotation: true } }, [a, b]))[0]).toHaveLength(1)
  })

  it('needs fields to match', async () => {
    await rejects(outputs('core.compareDatasets', { mergeByFields: { values: [] } }, [A, B]))
  })
})

describe('core.dateTime', () => {
  const utc = { timezone: 'UTC' }
  const one = async (config: Record<string, unknown>, row: Record<string, unknown> = {}) => (await first('core.dateTime', config, items(row)))[0].json

  it('gets the current date in the workflow timezone, with or without the time', async () => {
    expect(await one({ operation: 'getCurrentDate', includeTime: true })).toEqual({ currentDate: '2026-12-12T15:30:00.000+05:30' })
    expect(await one({ operation: 'getCurrentDate', includeTime: false })).toEqual({ currentDate: '2026-12-12T00:00:00.000+05:30' })
    expect(await one({ operation: 'getCurrentDate', includeTime: true, outputFieldName: 'now', options: utc })).toEqual({ now: '2026-12-12T10:00:00.000Z' })
  })

  it('adds and subtracts', async () => {
    expect(await one({ operation: 'addToDate', date: '2026-01-31T00:00:00.000Z', magnitude: 1, timeUnit: 'months', options: utc })).toEqual({ 'new date': '2026-02-28T00:00:00.000Z' })
    expect(await one({ operation: 'subtractFromDate', date: '2026-01-31T00:00:00.000Z', magnitude: 2, timeUnit: 'days', outputFieldName: 'd', options: utc })).toEqual({ d: '2026-01-29T00:00:00.000Z' })
    expect((await one({ operation: 'addToDate', date: '2026-01-01T00:00:00.000Z', magnitude: 90, timeUnit: 'minutes', options: utc }))['new date']).toBe('2026-01-01T01:30:00.000Z')
  })

  it('formats with presets, custom formats, unix time and a source format', async () => {
    const date = '2026-03-15T13:45:10.000Z'
    expect(await one({ operation: 'formatDate', date, format: 'dd/MM/yyyy', options: utc })).toEqual({ formattedDate: '15/03/2026' })
    expect((await one({ operation: 'formatDate', date, format: 'custom', customFormat: 'yyyy-MM-dd HH:mm', options: utc })).formattedDate).toBe('2026-03-15 13:45')
    expect((await one({ operation: 'formatDate', date, format: 'X', options: utc })).formattedDate).toBe(String(Date.parse(date) / 1000))
    expect((await one({ operation: 'formatDate', date, format: 'ISO', options: utc })).formattedDate).toBe('2026-03-15T13:45:10.000Z')
    expect((await one({ operation: 'formatDate', date: '15/03/2026', format: 'yyyy-MM-dd', options: { ...utc, fromFormat: 'dd/MM/yyyy' } })).formattedDate).toBe('2026-03-15')
    expect((await one({ operation: 'formatDate', date: '2026-03-15T13:45:10.000Z', format: 'yyyy-MM-dd HH:mm', options: { timezone: 'Asia/Kolkata' } })).formattedDate).toBe('2026-03-15 19:15')
  })

  it('rounds down and up', async () => {
    const date = '2026-03-15T12:30:00.000Z'
    expect((await one({ operation: 'roundDate', date, mode: 'roundDown', toNearest: 'month', options: utc })).roundedDate).toBe('2026-03-01T00:00:00.000Z')
    expect((await one({ operation: 'roundDate', date, mode: 'roundDown', toNearest: 'hour', options: utc })).roundedDate).toBe('2026-03-15T12:00:00.000Z')
    expect((await one({ operation: 'roundDate', date, mode: 'roundUp', to: 'month', options: utc })).roundedDate).toBe('2026-03-31T23:59:59.999Z')
    expect((await one({ operation: 'roundDate', date, mode: 'roundUp', to: 'day', options: utc })).roundedDate).toBe('2026-03-15T23:59:59.999Z')
  })

  it('measures the time between dates', async () => {
    const dates = { startDate: '2026-01-01T00:00:00.000Z', endDate: '2026-01-02T12:00:00.000Z' }
    expect((await one({ operation: 'getTimeBetweenDates', ...dates, units: ['day', 'hour'], options: utc })).timeDifference).toEqual({ days: 1, hours: 12 })
    expect((await one({ operation: 'getTimeBetweenDates', ...dates, units: ['hour'], options: utc })).timeDifference).toEqual({ hours: 36 })
    expect((await one({ operation: 'getTimeBetweenDates', ...dates, units: ['day', 'hour'], options: { ...utc, isoString: true } })).timeDifference).toBe('P1DT12H')
  })

  it('extracts parts', async () => {
    const date = '2026-03-15T13:45:10.000Z'
    const part = async (p: string) => (await one({ operation: 'extractDate', date, part: p, options: utc })).extractedDate
    expect([await part('year'), await part('month'), await part('day'), await part('hour'), await part('minute'), await part('second'), await part('week')]).toEqual([2026, 3, 15, 13, 45, 10, 11])
  })

  it('keeps input fields on request', async () => {
    const out = await first('core.dateTime', { operation: 'getCurrentDate', includeTime: true, options: { ...utc, includeInputFields: true } }, items({ keep: 1 }))
    expect(out[0].json).toEqual({ keep: 1, currentDate: '2026-12-12T10:00:00.000Z' })
  })

  it('accepts epoch times and rejects bad dates', async () => {
    expect((await one({ operation: 'formatDate', date: 1767225600, format: 'yyyy-MM-dd', options: utc })).formattedDate).toBe('2026-01-01')
    await rejects(first('core.dateTime', { operation: 'formatDate', date: 'not a date', format: 'yyyy-MM-dd' }, items({})), /Invalid date/)
    await rejects(first('core.dateTime', { operation: 'getCurrentDate', includeTime: true, options: { timezone: 'Nowhere/Land' } }, items({})), /timezone/i)
  })
})

describe('core.crypto', () => {
  const one = async (config: Record<string, unknown>, row: Record<string, unknown> = {}, tweak?: (c: ItemsContext) => void) => {
    const ctx = fakeCtx('core.crypto', config, items(row))
    tweak?.(ctx)
    const r = await DATA_EXECUTORS['core.crypto'].run(ctx)
    if (r.kind !== 'output') throw new Error('expected output')
    return r.outputs[0][0].json
  }

  it('hashes text with every algorithm', async () => {
    const expected: Record<string, string> = {
      MD5: '5d41402abc4b2a76b9719d911017c592',
      SHA1: 'aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d',
      SHA256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    }
    for (const [type, hex] of Object.entries(expected)) expect((await one({ action: 'hash', type, value: 'hello', dataPropertyName: 'h', encoding: 'hex' })).h).toBe(hex)
    for (const type of ['SHA384', 'SHA512', 'SHA3-256', 'SHA3-384', 'SHA3-512']) expect(String((await one({ action: 'hash', type, value: 'hello', encoding: 'hex' })).data)).toMatch(/^[0-9a-f]{64,128}$/)
  })

  it('encodes as base64 and keeps the item', async () => {
    const out = await one({ action: 'hash', type: 'MD5', value: 'hello', encoding: 'base64' }, { keep: 1 })
    expect(out).toEqual({ keep: 1, data: Buffer.from('5d41402abc4b2a76b9719d911017c592', 'hex').toString('base64') })
  })

  it('hashes a file', async () => {
    const ctx = fakeCtx('core.crypto', { action: 'hash', type: 'SHA256', binaryData: true, binaryPropertyName: 'f', encoding: 'hex' }, [{ json: {}, binary: { f: { mimeType: 'text/plain', data: Buffer.from('hello').toString('base64') } } }])
    const r = await DATA_EXECUTORS['core.crypto'].run(ctx)
    expect(r.kind === 'output' && r.outputs[0][0].json.data).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824')
    await rejects(DATA_EXECUTORS['core.crypto'].run(fakeCtx('core.crypto', { action: 'hash', type: 'MD5', binaryData: true, binaryPropertyName: 'nope' }, items({}))))
  })

  it('computes an HMAC from a secret by name', async () => {
    const cfg = { action: 'hmac', type: 'SHA256', value: 'hello', secret: 'HMAC_KEY', encoding: 'hex' }
    const out = await one(cfg, {}, c => (c.helpers.secret = vi.fn((n: string) => (n === 'HMAC_KEY' ? 'k' : undefined))))
    expect(out.data).toBe(createHmac('sha256', 'k').update('hello').digest('hex'))
    await rejects(DATA_EXECUTORS['core.crypto'].run(fakeCtx('core.crypto', cfg, items({}))), /HMAC_KEY/)
    await rejects(DATA_EXECUTORS['core.crypto'].run(fakeCtx('core.crypto', { ...cfg, secret: '' }, items({}))))
  })

  it('signs with a private key secret', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    const out = await one({ action: 'sign', value: 'hello', privateKey: 'PRIV', algorithm: 'RSA-SHA256', encoding: 'base64' }, {}, c => (c.helpers.secret = vi.fn(() => pem)))
    expect(createVerify('RSA-SHA256').update('hello').verify(publicKey, String(out.data), 'base64')).toBe(true)
  })

  it('generates random values', async () => {
    expect(String((await one({ action: 'generate', encodingType: 'uuid', dataPropertyName: 'id' })).id)).toMatch(/^[0-9a-f-]{36}$/)
    expect(String((await one({ action: 'generate', encodingType: 'hex', stringLength: 15 })).data)).toMatch(/^[0-9a-f]{15}$/)
    expect(String((await one({ action: 'generate', encodingType: 'base64', stringLength: 10 })).data)).toHaveLength(10)
    expect(String((await one({ action: 'generate', encodingType: 'ascii', stringLength: 12 })).data)).toMatch(/^[A-Za-z0-9]{12}$/)
  })
})

describe('core.html', () => {
  const page = '<div id="box">Keep<span class="x">Drop</span></div><p class="a">Hello   World</p><a href="/x">link</a><p class="a">Two</p><input value="v1">'
  const extract = async (rows: Record<string, unknown>[], extra: Record<string, unknown> = {}, source = page) =>
    (await first('core.html', { operation: 'extractHtmlContent', sourceData: 'json', dataPropertyName: 'data', extractionValues: { values: rows }, ...extra }, items({ data: source })))[0].json

  it('generates a template', async () => {
    expect(jsons(await first('core.html', { operation: 'generateHtmlTemplate', html: '<p>Hi</p>' }, items({}, {})))).toEqual([{ html: '<p>Hi</p>' }, { html: '<p>Hi</p>' }])
  })

  it('extracts text, with and without arrays', async () => {
    expect(await extract([{ key: 't', cssSelector: 'p.a', returnValue: 'text', returnArray: true }])).toEqual({ t: ['Hello World', 'Two'] })
    expect(await extract([{ key: 't', cssSelector: 'p.a', returnValue: 'text' }])).toEqual({ t: 'Hello World, Two' })
  })

  it('extracts attributes, html and values', async () => {
    expect(await extract([{ key: 'u', cssSelector: 'a', returnValue: 'attribute', attribute: 'href' }, { key: 'h', cssSelector: '#box', returnValue: 'html' }, { key: 'v', cssSelector: 'input', returnValue: 'value' }])).toEqual({ u: '/x', h: 'Keep<span class="x">Drop</span>', v: 'v1' })
  })

  it('skips selectors', async () => {
    expect((await extract([{ key: 't', cssSelector: '#box', returnValue: 'text', skipSelectors: '.x' }])).t).toBe('Keep')
  })

  it('gives null or an empty list when nothing matches', async () => {
    expect(await extract([{ key: 'a', cssSelector: '.nope' }, { key: 'b', cssSelector: '.nope', returnArray: true }])).toEqual({ a: null, b: [] })
  })

  it('trims and cleans up text unless told not to', async () => {
    const html = '<p> Hi   there </p>'
    const row = [{ key: 't', cssSelector: 'p', returnValue: 'text' }]
    expect((await extract(row, {}, html)).t).toBe('Hi there')
    expect((await extract(row, { options: { cleanUpText: false, trimValues: false } }, html)).t).toBe(' Hi   there ')
    expect((await extract(row, { options: { cleanUpText: false, trimValues: true } }, html)).t).toBe('Hi   there')
  })

  it('reads the HTML from a file', async () => {
    const inp: Item[] = [{ json: {}, binary: { f: { mimeType: 'text/html', data: Buffer.from('<h1>T</h1>').toString('base64') } } }]
    const out = await first('core.html', { operation: 'extractHtmlContent', sourceData: 'binary', binaryPropertyName: 'f', extractionValues: { values: [{ key: 'h', cssSelector: 'h1', returnValue: 'text' }] } }, inp)
    expect(jsons(out)).toEqual([{ h: 'T' }])
    await rejects(first('core.html', { operation: 'extractHtmlContent', sourceData: 'json', dataPropertyName: 'missing', extractionValues: { values: [] } }, items({})), /missing/)
  })

  it('converts items to a table', async () => {
    const out = await first('core.html', { operation: 'convertToHtmlTable' }, items({ a: 1, b: 'x<y' }, { a: 2, c: { d: 1 } }))
    expect(out).toHaveLength(1)
    const t = String(out[0].json.table)
    expect(t).toContain('<th>a</th><th>b</th><th>c</th>')
    expect(t).toContain('<td>x&lt;y</td>')
    expect(t).toContain('<td>{&quot;d&quot;:1}</td>')
    expect(t).toContain('<style>')
    expect(out[0].pairedItem).toEqual([{ item: 0 }, { item: 1 }])
  })

  it('applies table options', async () => {
    const out = await first('core.html', { operation: 'convertToHtmlTable', options: { capitalize: true, customStyling: true, caption: 'Cap', tableAttributes: 'id="t"', headerAttributes: 'class="h"', rowAttributes: 'class="r"', cellAttributes: 'class="c"' } }, items({ name: 'n' }))
    const t = String(out[0].json.table)
    expect(t).toContain('<table id="t">')
    expect(t).toContain('<caption>Cap</caption>')
    expect(t).toContain('<th class="h">Name</th>')
    expect(t).toContain('<tr class="r">')
    expect(t).toContain('<td class="c">n</td>')
    expect(t).not.toContain('<style>')
  })
})

describe('core.xml', () => {
  const toXml = async (row: Record<string, unknown>, options: Record<string, unknown> = {}) => String((await first('core.xml', { mode: 'jsonToxml', dataPropertyName: 'data', options }, items(row)))[0].json.data)
  const toJson = async (xml: string, options: Record<string, unknown> = {}) => (await first('core.xml', { mode: 'xmlToJson', dataPropertyName: 'data', options }, items({ data: xml })))[0].json as Record<string, any>

  it('builds XML with a declaration, a root and attributes', async () => {
    const x = await toXml({ root: { a: '1', b: ['x', 'y'], c: { $: { id: '5' }, _: 't' } } })
    expect(x.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')).toBe(true)
    expect(x).toContain('<a>1</a>')
    expect(x).toContain('<b>x</b>')
    expect(x).toContain('<b>y</b>')
    expect(x).toContain('<c id="5">t</c>')
  })

  it('wraps several top-level keys in the root name and can drop the declaration', async () => {
    const x = await toXml({ a: 1, b: 2 }, { headless: true, rootName: 'doc' })
    expect(x.startsWith('<doc>')).toBe(true)
    expect(x).toContain('<b>2</b>')
    expect(await toXml({ a: 1, b: 2 })).toContain('<root>')
  })

  it('wraps text in CDATA on request', async () => {
    expect(await toXml({ r: { a: 'x<y' } }, { cdata: true })).toContain('<![CDATA[x<y]]>')
  })

  it('reads XML into JSON with the root', async () => {
    expect(await toJson('<root><a>1</a><b>x</b><b>y</b></root>')).toEqual({ root: { a: '1', b: ['x', 'y'] } })
  })

  it('honours explicitRoot and explicitArray', async () => {
    expect(await toJson('<root><a>1</a></root>', { explicitRoot: false })).toEqual({ a: '1' })
    expect(await toJson('<root><a>1</a></root>', { explicitArray: true })).toEqual({ root: [{ a: ['1'] }] })
  })

  it('handles attributes: merged, grouped or ignored', async () => {
    const xml = '<r><i id="5">t</i></r>'
    expect((await toJson(xml)).r.i).toEqual({ id: '5', _: 't' })
    expect((await toJson(xml, { mergeAttrs: false })).r.i).toEqual({ $: { id: '5' }, _: 't' })
    expect((await toJson(xml, { mergeAttrs: false, attrkey: '@', charkey: '#' })).r.i).toEqual({ '@': { id: '5' }, '#': 't' })
    expect((await toJson(xml, { ignoreAttrs: true })).r.i).toBe('t')
  })

  it('normalizes tags, trims and normalizes text', async () => {
    expect(await toJson('<ROOT><A>1</A></ROOT>', { normalizeTags: true })).toEqual({ root: { a: '1' } })
    expect((await toJson('<r><a>  x </a></r>', { trim: true })).r.a).toBe('x')
    expect((await toJson('<r><a>x   y</a></r>', { normalize: true })).r.a).toBe('x y')
  })

  it('fails on a missing or broken property', async () => {
    await rejects(first('core.xml', { mode: 'xmlToJson', dataPropertyName: 'nope' }, items({})), /nope/)
  })
})

describe('core.markdown', () => {
  const toHtml = async (markdown: string, options: Record<string, unknown> = {}) => String((await first('core.markdown', { mode: 'markdownToHtml', markdown, destinationKey: 'data', options }, items({})))[0].json.data)
  const toMd = async (html: string, options: Record<string, unknown> = {}, destinationKey = 'data') => String((await first('core.markdown', { mode: 'htmlToMarkdown', html, destinationKey, options }, items({})))[0].json[destinationKey])

  it('renders markdown', async () => {
    const h = await toHtml('# Title\n\n**bold**')
    expect(h).toContain('<h1>Title</h1>')
    expect(h).toContain('<strong>bold</strong>')
  })

  it('adds header ids, new-window links, tables, line breaks and a document', async () => {
    expect(await toHtml('# My Title', { noHeaderId: false })).toContain('<h1 id="my-title">')
    expect(await toHtml('[a](http://x.com)', { openLinksInNewWindow: true })).toContain('target="_blank"')
    expect(await toHtml('|a|b|\n|-|-|\n|1|2|', { tables: true })).toContain('<table>')
    expect(await toHtml('a\nb', { simpleLineBreaks: true })).toContain('<br')
    expect(await toHtml('a\nb')).not.toContain('<br')
    expect((await toHtml('x', { completeHTMLDocument: true })).startsWith('<!DOCTYPE html>')).toBe(true)
  })

  it('converts HTML to markdown', async () => {
    expect(await toMd('<h1>T</h1><p><strong>b</strong> <em>i</em></p>')).toBe('# T\n\n**b** _i_')
    expect(await toMd('<h1>T</h1>', { headingStyle: 'setext' })).toBe('T\n=')
    expect(await toMd('<p>a<img src="x.png">b</p>', { ignore: 'img' })).toBe('ab')
    expect(await toMd('<ul><li>a</li></ul>', { bulletMarker: '-' })).toMatch(/^-\s+a$/)
    expect(await toMd('<p><b>b</b> <i>i</i></p>', { strongDelimiter: '__', emDelimiter: '*' })).toBe('__b__ *i*')
    expect(await toMd('<p><a href="http://x.com">x</a></p>')).toBe('[x](http://x.com)')
    expect(await toMd('<hr>', { hr: '***' })).toBe('***')
    expect(await toMd('<pre><code>a</code></pre>', { codeBlockStyle: 'indented' })).toBe('    a')
    expect(await toMd('<p>x</p>', {}, 'md')).toBe('x')
  })

  it('references links when asked', async () => {
    const md = await toMd('<p><a href="http://x.com">x</a></p>', { linkStyle: 'referenced', linkReferenceStyle: 'full' })
    expect(md).toContain('[x][1]')
    expect(md).toContain('[1]: http://x.com')
  })
})

describe('core.jwt', () => {
  const SECRET = 'a-long-enough-test-secret-for-hs256-0123456789'
  const withSecrets = (map: Record<string, string>) => (c: ItemsContext) => void (c.helpers.secret = vi.fn((n: string) => map[n]))
  async function run(config: Record<string, unknown>, tweak?: (c: ItemsContext) => void, over: Over = {}) {
    const ctx = fakeCtx('core.jwt', config, items({}), over)
    tweak?.(ctx)
    const r = await DATA_EXECUTORS['core.jwt'].run(ctx)
    if (r.kind !== 'output') throw new Error('expected output')
    return r.outputs[0][0].json as Record<string, any>
  }
  const keys = withSecrets({ S: SECRET })

  it('signs with claims, then decodes and verifies', async () => {
    const { token } = await run({ operation: 'sign', secret: 'S', claims: { audience: 'aud', issuer: 'iss', subject: 'sub', jwtid: 'jid', expiresIn: 600 } }, keys)
    expect(String(token).split('.')).toHaveLength(3)
    const decoded = await run({ operation: 'decode', token })
    expect(decoded.payload).toMatchObject({ aud: 'aud', iss: 'iss', sub: 'sub', jti: 'jid', iat: 1797069600, exp: 1797070200 })
    const verified = await run({ operation: 'verify', secret: 'S', token, options: { algorithm: 'HS256' } }, keys)
    expect(verified.payload.sub).toBe('sub')
  })

  it('signs a JSON payload with an algorithm and key id', async () => {
    const { token } = await run({ operation: 'sign', secret: 'S', useJson: true, claimsJson: '{"role":"admin"}', options: { algorithm: 'HS512', kid: 'k1' } }, keys)
    const full = await run({ operation: 'decode', token, options: { complete: true } })
    expect(full.header).toMatchObject({ alg: 'HS512', typ: 'JWT', kid: 'k1' })
    expect(full.payload.role).toBe('admin')
    expect(typeof full.signature).toBe('string')
    expect(full.payload.exp).toBeUndefined()
  })

  it('rejects a wrong secret and a tampered token', async () => {
    const { token } = await run({ operation: 'sign', secret: 'S', claims: {} }, keys)
    await rejects(run({ operation: 'verify', secret: 'OTHER', token }, withSecrets({ OTHER: `${SECRET}-different` })), /not valid/)
    await rejects(run({ operation: 'verify', secret: 'S', token: `${token}x` }, keys))
  })

  it('checks expiry, with an option to ignore it and a clock tolerance', async () => {
    const { token } = await run({ operation: 'sign', secret: 'S', claims: { expiresIn: 60 } }, keys)
    const later = { now: new Date('2026-12-12T11:00:00Z') }
    await rejects(run({ operation: 'verify', secret: 'S', token }, keys, later), /exp/)
    expect((await run({ operation: 'verify', secret: 'S', token, options: { ignoreExpiration: true } }, keys, later)).payload.exp).toBeDefined()
    const justAfter = { now: new Date('2026-12-12T10:01:30Z') }
    await rejects(run({ operation: 'verify', secret: 'S', token }, keys, justAfter))
    expect((await run({ operation: 'verify', secret: 'S', token, options: { clockTolerance: 60 } }, keys, justAfter)).payload.sub).toBeUndefined()
  })

  it('checks not-before, with an option to ignore it', async () => {
    const { token } = await run({ operation: 'sign', secret: 'S', claims: { notBefore: 3600, expiresIn: 7200 } }, keys)
    await rejects(run({ operation: 'verify', secret: 'S', token }, keys))
    expect((await run({ operation: 'verify', secret: 'S', token, options: { ignoreNotBefore: true } }, keys)).payload.nbf).toBeDefined()
  })

  it('signs and verifies with RSA keys held as secrets', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const secrets = withSecrets({ PRIV: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), PUB: publicKey.export({ type: 'spki', format: 'pem' }).toString() })
    const { token } = await run({ operation: 'sign', secret: 'PRIV', claims: {}, options: { algorithm: 'RS256' } }, secrets)
    expect((await run({ operation: 'verify', secret: 'PUB', token, options: { algorithm: 'RS256' } }, secrets)).payload.iat).toBeDefined()
    await rejects(run({ operation: 'sign', secret: 'PRIV', claims: {}, options: { algorithm: 'RS256' } }, withSecrets({ PRIV: 'not a key' })))
  })

  it('needs a secret, a token and a JSON object', async () => {
    await rejects(run({ operation: 'sign', secret: 'S', claims: {} }), /S/)
    await rejects(run({ operation: 'sign', secret: '', claims: {} }, keys))
    await rejects(run({ operation: 'decode', token: '' }))
    await rejects(run({ operation: 'decode', token: 'garbage' }))
    await rejects(run({ operation: 'sign', secret: 'S', useJson: true, claimsJson: '[1]' }, keys))
  })
})
