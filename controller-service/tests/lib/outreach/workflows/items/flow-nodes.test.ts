import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { FLOW_EXECUTORS } from '@controller/lib/outreach/workflows/items/nodes/flow'
import { CORE_FLOW_NODES, mergeInputs, switchPortLabels, switchPorts } from '@controller/lib/outreach/workflows/node-manifest/core-flow'
import { NodeError } from '@controller/lib/outreach/workflows/items/errors'
import type { Item, ItemsContext, ItemsResult } from '@controller/lib/outreach/workflows/items/types'
import type { WorkflowEvent } from '@controller/lib/outreach/workflows/types'
import { fakeCtx, items } from './fake-ctx'

const cond = (type: string, operation: string, leftValue: unknown, rightValue?: unknown) => ({ leftValue, rightValue, operator: { type, operation } })
const filterOf = (...conditions: unknown[]) => ({ combinator: 'and', conditions })

/** A context where some parameters are computed per item (what an expression does). */
function ctxWith(type: string, config: Record<string, unknown>, inputs: Item[][] | Item[], perItem: Record<string, (i: number) => unknown> = {}): ItemsContext {
  const base = fakeCtx(type, config, inputs)
  return fakeCtx(type, config, inputs, { param: ((name: string, i = 0, fb?: unknown) => (perItem[name] ? perItem[name](i) : base.param(name, i, fb))) as ItemsContext['param'] })
}

const outputs = (r: ItemsResult): Item[][] => {
  if (r.kind !== 'output') throw new Error(`expected output, got ${r.kind}`)
  return r.outputs
}
const jsons = (list: Item[]) => list.map(x => x.json)
const run = async (type: string, ctx: ItemsContext) => outputs(await FLOW_EXECUTORS[type].run(ctx))

const rows = items({ n: 1, s: 'A' }, { n: 5, s: 'b' }, { n: 9, s: 'C' })

describe('manifest', () => {
  it('describes every flow node as an items node', () => {
    for (const [key, spec] of Object.entries(CORE_FLOW_NODES)) {
      expect(key.startsWith('core.')).toBe(true)
      expect(spec.items).toBe(true)
      expect(spec.n8nType).toMatch(/^n8n-nodes-base\./)
      expect(spec.category).toBe('flow')
      expect(FLOW_EXECUTORS[key], key).toBeTruthy()
    }
    expect(Object.keys(FLOW_EXECUTORS).sort()).toEqual(Object.keys(CORE_FLOW_NODES).sort())
  })
  it('names switch outputs', () => {
    expect(switchPorts({ mode: 'rules', rules: { values: [{}, {}] } })).toEqual(['0', '1'])
    // Ids stay positional when outputs are renamed, so wires survive; the names are labels only.
    const renamed = { mode: 'rules', rules: { values: [{ renameOutput: true, outputKey: 'big' }, {}] }, options: { fallbackOutput: 'extra', renameFallbackOutput: 'rest' } }
    expect(switchPorts(renamed)).toEqual(['0', '1', 'fallback'])
    expect(switchPortLabels(renamed)).toEqual({ 0: 'big', fallback: 'rest' })
    expect(switchPorts({ mode: 'expression', numberOutputs: 3 })).toEqual(['0', '1', '2'])
  })
  it('sizes merge inputs', () => {
    expect(mergeInputs({ mode: 'append', numberInputs: 4 })).toEqual(['input1', 'input2', 'input3', 'input4'])
    expect(mergeInputs({ mode: 'chooseBranch', numberInputs: 3 })).toHaveLength(3)
    expect(mergeInputs({ mode: 'combine', numberInputs: 5 })).toEqual(['input1', 'input2'])
  })
})

describe('core.if', () => {
  const gt3 = (i: number) => filterOf(cond('number', 'gt', rows[i].json.n, 3))
  it('sends items to true and false and pairs them', async () => {
    const [yes, no] = await run('core.if', ctxWith('core.if', {}, rows, { conditions: gt3 }))
    expect(jsons(yes)).toEqual([{ n: 5, s: 'b' }, { n: 9, s: 'C' }])
    expect(jsons(no)).toEqual([{ n: 1, s: 'A' }])
    expect(yes[0].pairedItem).toEqual({ item: 1 })
  })
  it('ignores case via options', async () => {
    const eq = (i: number) => filterOf(cond('string', 'equals', rows[i].json.s, 'a'))
    const strict = await run('core.if', ctxWith('core.if', {}, rows, { conditions: eq }))
    expect(strict[0]).toHaveLength(0)
    const loose = await run('core.if', ctxWith('core.if', { options: { ignoreCase: true } }, rows, { conditions: eq }))
    expect(jsons(loose[0])).toEqual([{ n: 1, s: 'A' }])
  })
  it('converts types only when asked', async () => {
    const conds = filterOf(cond('number', 'equals', '5', 5))
    await expect(run('core.if', fakeCtx('core.if', { conditions: conds }, items({})))).rejects.toThrow(NodeError)
    const [yes] = await run('core.if', fakeCtx('core.if', { conditions: conds, looseTypeValidation: true }, items({})))
    expect(yes).toHaveLength(1)
  })
  it('reports the failing item', async () => {
    const err = await run('core.if', fakeCtx('core.if', { conditions: filterOf(cond('number', 'gt', 'x', 1)) }, items({}))).catch(e => e)
    expect(err).toBeInstanceOf(NodeError)
    expect(err.itemIndex).toBe(0)
  })
  it('handles no input', async () => expect(await run('core.if', fakeCtx('core.if', { conditions: filterOf() }, []))).toEqual([[], []]))
})

describe('core.filter', () => {
  it('keeps matching items', async () => {
    const [kept] = await run('core.filter', ctxWith('core.filter', {}, rows, { conditions: i => filterOf(cond('number', 'lt', rows[i].json.n, 6)) }))
    expect(jsons(kept)).toEqual([{ n: 1, s: 'A' }, { n: 5, s: 'b' }])
    expect(kept[1].pairedItem).toEqual({ item: 1 })
  })
  it('supports ignoreCase and looseTypeValidation', async () => {
    const [kept] = await run('core.filter', ctxWith('core.filter', { options: { ignoreCase: true }, looseTypeValidation: true }, rows, { conditions: i => filterOf(cond('string', 'startsWith', rows[i].json.s, 'c'), cond('number', 'equals', String(rows[i].json.n), 9)) }))
    expect(jsons(kept)).toEqual([{ n: 9, s: 'C' }])
  })
})

describe('core.switch', () => {
  const rules = (...fs: unknown[]) => ({ values: fs.map(conditions => ({ conditions, renameOutput: false })) })
  const byN = (limit: number) => (i: number) => filterOf(cond('number', 'lt', rows[i].json.n, limit))
  const perItemRules = (...limits: number[]) => (i: number) => rules(...limits.map(l => byN(l)(i)))

  it('routes to the first matching rule', async () => {
    const out = await run('core.switch', ctxWith('core.switch', { mode: 'rules', rules: perItemRules(2, 6)(0) }, rows, { 'rules.values': i => perItemRules(2, 6)(i).values }))
    expect(out.map(jsons)).toEqual([[{ n: 1, s: 'A' }], [{ n: 5, s: 'b' }]])
  })
  it('sends to every matching rule when asked', async () => {
    const out = await run('core.switch', ctxWith('core.switch', { mode: 'rules', rules: perItemRules(2, 6)(0), options: { allMatchingOutputs: true } }, rows, { 'rules.values': i => perItemRules(2, 6)(i).values }))
    expect(out.map(x => x.length)).toEqual([1, 2])
  })
  it('has an extra fallback output', async () => {
    const out = await run('core.switch', ctxWith('core.switch', { mode: 'rules', rules: perItemRules(2)(0), options: { fallbackOutput: 'extra' } }, rows, { 'rules.values': i => perItemRules(2)(i).values }))
    expect(out).toHaveLength(2)
    expect(jsons(out[1])).toEqual([{ n: 5, s: 'b' }, { n: 9, s: 'C' }])
  })
  it('can fall back to a rule output', async () => {
    const out = await run('core.switch', ctxWith('core.switch', { mode: 'rules', rules: perItemRules(2, 0)(0), options: { fallbackOutput: '1' } }, rows, { 'rules.values': i => perItemRules(2, 0)(i).values }))
    expect(out.map(x => x.length)).toEqual([1, 2])
  })
  it('drops unmatched items without a fallback', async () => {
    const out = await run('core.switch', ctxWith('core.switch', { mode: 'rules', rules: perItemRules(2)(0) }, rows, { 'rules.values': i => perItemRules(2)(i).values }))
    expect(out.map(x => x.length)).toEqual([1])
  })
  it('expression mode picks the output by number', async () => {
    const out = await run('core.switch', ctxWith('core.switch', { mode: 'expression', numberOutputs: 3 }, rows, { output: i => [2, 0, 2][i] }))
    expect(out.map(x => x.length)).toEqual([1, 0, 2])
  })
  it('expression mode rejects an output that does not exist', async () => {
    const err = await run('core.switch', ctxWith('core.switch', { mode: 'expression', numberOutputs: 2 }, rows, { output: () => 7 })).catch(e => e)
    expect(err).toBeInstanceOf(NodeError)
    expect(err.itemIndex).toBe(0)
  })
})

describe('core.merge', () => {
  const a = items({ id: 1, x: 'a' }, { id: 2, x: 'b' }, { id: 3, x: 'c' })
  const b = items({ id: 2, y: 'B' }, { id: 3, y: 'C' }, { id: 4, y: 'D' })
  const merge = async (config: Record<string, unknown>, ins: Item[][] = [a, b]) => (await run('core.merge', fakeCtx('core.merge', config, ins)))[0]

  it('appends two or more inputs', async () => {
    const r = await merge({ mode: 'append' })
    expect(r).toHaveLength(6)
    expect(r[3].pairedItem).toEqual({ item: 0, input: 1 })
    expect(await merge({ mode: 'append', numberInputs: 3 }, [a, b, items({ z: 1 })])).toHaveLength(7)
  })
  it('treats a missing input as empty', async () => expect(jsons(await merge({ mode: 'append' }, [a]))).toEqual(jsons(a)))
  it('chooses a branch', async () => {
    expect(jsons(await merge({ mode: 'chooseBranch', output: 'specifiedInput', useDataOfInput: 2 }))).toEqual(jsons(b))
    expect(jsons(await merge({ mode: 'chooseBranch', output: 'empty' }))).toEqual([{}])
  })
  it('rejects SQL mode', async () => {
    await expect(merge({ mode: 'combineBySql' })).rejects.toThrow(NodeError)
  })

  it('combines by position', async () => {
    const r = await merge({ mode: 'combine', combineBy: 'combineByPosition' })
    expect(jsons(r)).toEqual([{ id: 2, x: 'a', y: 'B' }, { id: 3, x: 'b', y: 'C' }, { id: 4, x: 'c', y: 'D' }])
    expect(r[0].pairedItem).toEqual([{ item: 0, input: 0 }, { item: 0, input: 1 }])
  })
  it('keeps unpaired items on request', async () => {
    const r = await merge({ mode: 'combine', combineBy: 'combineByPosition', options: { includeUnpaired: true } }, [a, items({ q: 1 })])
    expect(r).toHaveLength(3)
    expect(await merge({ mode: 'combine', combineBy: 'combineByPosition' }, [a, items({ q: 1 })])).toHaveLength(1)
  })
  it('combines every pair', async () => {
    const r = await merge({ mode: 'combine', combineBy: 'combineAll' }, [items({ a: 1 }, { a: 2 }), items({ b: 1 }, { b: 2 })])
    expect(jsons(r)).toEqual([{ a: 1, b: 1 }, { a: 1, b: 2 }, { a: 2, b: 1 }, { a: 2, b: 2 }])
  })

  describe('by matching fields', () => {
    const by = (over: Record<string, unknown>) => merge({ mode: 'combine', combineBy: 'combineByFields', fieldsToMatchString: 'id', ...over })
    it('keeps matches (both, input 1, input 2)', async () => {
      expect(jsons(await by({}))).toEqual([{ id: 2, x: 'b', y: 'B' }, { id: 3, x: 'c', y: 'C' }])
      expect(jsons(await by({ outputDataFrom: 'input1' }))).toEqual([{ id: 2, x: 'b' }, { id: 3, x: 'c' }])
      expect(jsons(await by({ outputDataFrom: 'input2' }))).toEqual([{ id: 2, y: 'B' }, { id: 3, y: 'C' }])
    })
    it('keeps non-matches', async () => {
      expect(jsons(await by({ joinMode: 'keepNonMatches' }))).toEqual([{ id: 1, x: 'a' }, { id: 4, y: 'D' }])
      expect(jsons(await by({ joinMode: 'keepNonMatches', outputDataFrom: 'input1' }))).toEqual([{ id: 1, x: 'a' }])
      expect(jsons(await by({ joinMode: 'keepNonMatches', outputDataFrom: 'input2' }))).toEqual([{ id: 4, y: 'D' }])
    })
    it('keeps everything', async () => {
      expect(jsons(await by({ joinMode: 'keepEverything' }))).toEqual([{ id: 2, x: 'b', y: 'B' }, { id: 3, x: 'c', y: 'C' }, { id: 1, x: 'a' }, { id: 4, y: 'D' }])
    })
    it('enriches input 1 or input 2', async () => {
      expect(jsons(await by({ joinMode: 'enrichInput1' }))).toEqual([{ id: 1, x: 'a' }, { id: 2, x: 'b', y: 'B' }, { id: 3, x: 'c', y: 'C' }])
      expect(jsons(await by({ joinMode: 'enrichInput2' }))).toEqual([{ id: 2, x: 'b', y: 'B' }, { id: 3, x: 'c', y: 'C' }, { id: 4, y: 'D' }])
    })
    it('matches differently named fields', async () => {
      const r = await merge({ mode: 'combine', combineBy: 'combineByFields', advanced: true, mergeByFields: { values: [{ field1: 'id', field2: 'ref' }] } }, [a, items({ ref: 3, z: 1 })])
      expect(jsons(r)).toEqual([{ id: 3, x: 'c', ref: 3, z: 1 }])
    })
    it('needs fields to match', async () => {
      await expect(by({ fieldsToMatchString: '' })).rejects.toThrow(/at least one pair/)
    })
    it('fuzzy compare equates 1 and "1"', async () => {
      const ins = [items({ id: 1, x: 1 }), items({ id: '1', y: 2 })]
      expect(await merge({ mode: 'combine', combineBy: 'combineByFields', fieldsToMatchString: 'id' }, ins)).toHaveLength(0)
      expect(await merge({ mode: 'combine', combineBy: 'combineByFields', fieldsToMatchString: 'id', options: { fuzzyCompare: true } }, ins)).toHaveLength(1)
    })
    it('multiple matches: all or first', async () => {
      const ins = [items({ id: 1 }), items({ id: 1, v: 'p' }, { id: 1, v: 'q' })]
      expect(await merge({ mode: 'combine', combineBy: 'combineByFields', fieldsToMatchString: 'id' }, ins)).toHaveLength(2)
      expect(await merge({ mode: 'combine', combineBy: 'combineByFields', fieldsToMatchString: 'id', options: { multipleMatches: 'first' } }, ins)).toHaveLength(1)
    })
    it('dot notation can be disabled', async () => {
      const ins = [items({ 'a.b': 1 }), items({ 'a.b': 1, k: 1 })]
      const base = { mode: 'combine', combineBy: 'combineByFields', fieldsToMatchString: 'a.b' }
      expect(await merge(base, ins)).toHaveLength(0)
      expect(await merge({ ...base, options: { disableDotNotation: true } }, ins)).toHaveLength(1)
    })
    it('matches nested fields by path', async () => {
      const r = await merge({ mode: 'combine', combineBy: 'combineByFields', fieldsToMatchString: 'a.b' }, [items({ a: { b: 1 }, x: 1 }), items({ a: { b: 1 }, y: 2 })])
      expect(jsons(r)).toEqual([{ a: { b: 1 }, x: 1, y: 2 }])
    })
  })

  describe('clash handling', () => {
    const pos = (clash: Record<string, unknown>, l: Record<string, unknown>, r: Record<string, unknown>) => merge({ mode: 'combine', combineBy: 'combineByPosition', options: { clashHandling: { values: clash } } }, [items(l), items(r)]).then(x => x[0].json)
    it('prefers the last input by default, or input 1', async () => {
      expect(await pos({}, { a: 1 }, { a: 2 })).toEqual({ a: 2 })
      expect(await pos({ resolveClash: 'preferInput1' }, { a: 1 }, { a: 2 })).toEqual({ a: 1 })
    })
    it('adds a suffix', async () => expect(await pos({ resolveClash: 'addSuffix' }, { a: 1, k: 1 }, { a: 2 })).toEqual({ a_1: 1, a_2: 2, k: 1 }))
    it('deep or shallow merges nested objects', async () => {
      expect(await pos({ mergeMode: 'deepMerge' }, { n: { p: 1 } }, { n: { q: 2 } })).toEqual({ n: { p: 1, q: 2 } })
      expect(await pos({ mergeMode: 'shallowMerge' }, { n: { p: 1 } }, { n: { q: 2 } })).toEqual({ n: { q: 2 } })
    })
    it('can overwrite empty values', async () => {
      expect(await pos({ overrideEmpty: true }, { a: 'keep' }, { a: '' })).toEqual({ a: 'keep' })
      expect(await pos({ overrideEmpty: false }, { a: 'keep' }, { a: '' })).toEqual({ a: '' })
    })
  })
})

describe('core.splitInBatches', () => {
  it('loops in batches and emits everything on done', async () => {
    const all = items({ i: 1 }, { i: 2 }, { i: 3 }, { i: 4 }, { i: 5 })
    const ctx = fakeCtx('core.splitInBatches', { batchSize: 2 }, all)
    let [done, loop] = await run('core.splitInBatches', ctx)
    expect(done).toEqual([])
    expect(jsons(loop)).toEqual([{ i: 1 }, { i: 2 }])
    ctx.inputs = [loop]
    ;[done, loop] = await run('core.splitInBatches', ctx)
    expect(done).toEqual([])
    expect(jsons(loop)).toEqual([{ i: 3 }, { i: 4 }])
    expect(ctx.nodeState.get<{ noItemsLeft: boolean; currentRunIndex: number }>()).toMatchObject({ noItemsLeft: false, currentRunIndex: 1 })
    ctx.inputs = [loop]
    ;[done, loop] = await run('core.splitInBatches', ctx)
    expect(jsons(loop)).toEqual([{ i: 5 }])
    expect(ctx.nodeState.get<{ noItemsLeft: boolean }>()?.noItemsLeft).toBe(true)
    ctx.inputs = [loop]
    ;[done, loop] = await run('core.splitInBatches', ctx)
    expect(loop).toEqual([])
    expect(jsons(done)).toEqual([{ i: 1 }, { i: 2 }, { i: 3 }, { i: 4 }, { i: 5 }])
    // n8n keeps the state: items that come back later are added and "done" fires again
    ctx.inputs = [items({ i: 6 })]
    ;[done, loop] = await run('core.splitInBatches', ctx)
    expect(loop).toEqual([])
    expect(jsons(done)).toHaveLength(6)
  })
  it('defaults to one item per batch', async () => {
    const [, loop] = await run('core.splitInBatches', fakeCtx('core.splitInBatches', {}, items({ i: 1 }, { i: 2 })))
    expect(loop).toHaveLength(1)
  })
  it('ends at once with no items', async () => {
    expect(await run('core.splitInBatches', fakeCtx('core.splitInBatches', {}, []))).toEqual([[], []])
  })
  it('reset starts over', async () => {
    const ctx = fakeCtx('core.splitInBatches', { batchSize: 1, options: { reset: true } }, items({ i: 1 }, { i: 2 }))
    await run('core.splitInBatches', ctx)
    ctx.inputs = [items({ i: 9 })]
    const [done, loop] = await run('core.splitInBatches', ctx)
    expect(done).toEqual([])
    expect(jsons(loop)).toEqual([{ i: 9 }])
  })
})

describe('core.wait', () => {
  const ev = (data: Record<string, unknown>): WorkflowEvent => ({ kind: 'webhook', subjectType: 'none', subjectId: null, data })
  it('delays by an interval', async () => {
    const r = await FLOW_EXECUTORS['core.wait'].run(fakeCtx('core.wait', { resume: 'timeInterval', amount: 2, unit: 'minutes' }, items({ a: 1 })))
    expect(r).toMatchObject({ kind: 'delay', until: '2026-12-12T10:02:00.000Z' })
  })
  it.each([['seconds', '2026-12-12T10:00:03.000Z'], ['hours', '2026-12-12T13:00:00.000Z'], ['days', '2026-12-15T10:00:00.000Z']])('unit %s', async (unit, until) => {
    const r = await FLOW_EXECUTORS['core.wait'].run(fakeCtx('core.wait', { resume: 'timeInterval', amount: 3, unit }, items({})))
    expect(r).toMatchObject({ kind: 'delay', until })
  })
  it('passes straight through for no time', async () => {
    const out = await run('core.wait', fakeCtx('core.wait', { resume: 'timeInterval', amount: 0 }, items({ a: 1 })))
    expect(jsons(out[0])).toEqual([{ a: 1 }])
  })
  it('waits until a time, or goes on if it has passed', async () => {
    const future = await FLOW_EXECUTORS['core.wait'].run(fakeCtx('core.wait', { resume: 'specificTime', dateTime: '2026-12-13T10:00:00Z' }, items({})))
    expect(future).toMatchObject({ kind: 'delay', until: '2026-12-13T10:00:00.000Z' })
    const past = await run('core.wait', fakeCtx('core.wait', { resume: 'specificTime', dateTime: '2020-01-01T00:00:00Z' }, items({ a: 1 })))
    expect(past[0]).toHaveLength(1)
    await expect(FLOW_EXECUTORS['core.wait'].run(fakeCtx('core.wait', { resume: 'specificTime', dateTime: 'soon' }, items({})))).rejects.toThrow(NodeError)
  })
  it('waits for a webhook, with an optional limit', async () => {
    const ctx = fakeCtx('core.wait', { resume: 'webhook' }, items({}))
    const r = await FLOW_EXECUTORS['core.wait'].run(ctx)
    expect(r).toMatchObject({ kind: 'wait', wait: { event: 'webhook', match: { resumeRun: ctx.run.id, node: 'n1' }, timeoutAt: null } })
    const limited = await FLOW_EXECUTORS['core.wait'].run(fakeCtx('core.wait', { resume: 'webhook', limitWaitTime: true, limitType: 'afterTimeInterval', resumeAmount: 3, resumeUnit: 'hours' }, items({})))
    expect(limited).toMatchObject({ kind: 'wait', wait: { timeoutAt: '2026-12-12T13:00:00.000Z' } })
    const at = await FLOW_EXECUTORS['core.wait'].run(fakeCtx('core.wait', { resume: 'webhook', limitWaitTime: true, limitType: 'atSpecifiedTime', maxDateAndTime: '2026-12-20T00:00:00Z' }, items({})))
    expect(at).toMatchObject({ kind: 'wait', wait: { timeoutAt: '2026-12-20T00:00:00.000Z' } })
  })
  it('parks on a form and resumes with the submitted fields, files as binary', async () => {
    const r = await FLOW_EXECUTORS['core.wait'].run(fakeCtx('core.wait', { resume: 'form' }, items({})))
    expect(r).toMatchObject({ kind: 'wait', wait: { event: 'webhook' }, state: { resume: 'form', httpMethod: 'POST' } })
    const ctx = fakeCtx('core.wait', { resume: 'form' }, items({ a: 1 }))
    const bin = { f_0: { data: 'eA==', mimeType: 'text/plain', fileName: 'a.txt' } }
    const out = outputs(await FLOW_EXECUTORS['core.wait'].resume!(ctx, { kind: 'webhook', data: { body: { Name: 'Zoe', __binary: bin } } } as never, {}))[0]
    expect(out[0].json).toEqual({ Name: 'Zoe' })
    expect(out[0].binary).toEqual(bin)
  })
  it('resumes with the input items after a delay or a timeout', async () => {
    const ctx = fakeCtx('core.wait', { resume: 'timeInterval' }, items({ a: 1 }))
    expect(jsons(outputs(await FLOW_EXECUTORS['core.wait'].resume!(ctx, 'timeout', {}))[0])).toEqual([{ a: 1 }])
  })
  it('resumes with the request data on a webhook', async () => {
    const ctx = fakeCtx('core.wait', { resume: 'webhook' }, items({ a: 1 }))
    const out = outputs(await FLOW_EXECUTORS['core.wait'].resume!(ctx, ev({ body: { ok: true }, headers: { h: '1' }, query: { q: '2' }, params: {} }), {}))
    expect(jsons(out[0])).toEqual([{ headers: { h: '1' }, params: {}, query: { q: '2' }, body: { ok: true } }])
  })
})

describe('core.stopAndError', () => {
  it('fails with a message, fatally', async () => {
    const err = await FLOW_EXECUTORS['core.stopAndError'].run(fakeCtx('core.stopAndError', { errorType: 'errorMessage', errorMessage: 'boom' }, items({}))).catch(e => e)
    expect(err).toBeInstanceOf(NodeError)
    expect(err.message).toBe('boom')
    expect(err.fatal).toBe(true)
  })
  it('fails with an error object (JSON text or object)', async () => {
    const a = await FLOW_EXECUTORS['core.stopAndError'].run(fakeCtx('core.stopAndError', { errorType: 'errorObject', errorObject: '{"message":"bad","code":7}' }, items({}))).catch(e => e)
    expect(a.message).toBe('bad')
    expect(JSON.parse(a.description)).toEqual({ message: 'bad', code: 7 })
    const b = await FLOW_EXECUTORS['core.stopAndError'].run(fakeCtx('core.stopAndError', { errorType: 'errorObject', errorObject: { code: 1 } }, items({}))).catch(e => e)
    expect(b.message).toBe('{"code":1}')
    expect(b.fatal).toBe(true)
  })
  it('rejects bad JSON', async () => {
    await expect(FLOW_EXECUTORS['core.stopAndError'].run(fakeCtx('core.stopAndError', { errorType: 'errorObject', errorObject: '{' }, items({})))).rejects.toThrow(NodeError)
  })
})

describe('core.noOp', () => {
  it('passes items through', async () => {
    const out = await run('core.noOp', fakeCtx('core.noOp', {}, items({ a: 1 }, { a: 2 })))
    expect(jsons(out[0])).toEqual([{ a: 1 }, { a: 2 }])
    expect(out[0][1].pairedItem).toEqual({ item: 1 })
  })
})

describe('core.executeWorkflow', () => {
  const W = '00000000-0000-0000-0000-0000000000aa'
  it('runs once with all items', async () => {
    const ctx = fakeCtx('core.executeWorkflow', { workflowId: W, mode: 'once' }, items({ a: 1 }, { a: 2 }))
    vi.mocked(ctx.helpers.executeWorkflow).mockResolvedValue([{ json: { r: 1 } }])
    const out = await run('core.executeWorkflow', ctx)
    expect(ctx.helpers.executeWorkflow).toHaveBeenCalledTimes(1)
    expect(ctx.helpers.executeWorkflow).toHaveBeenCalledWith(W, expect.arrayContaining([expect.objectContaining({ json: { a: 1 } })]), { wait: true })
    expect(jsons(out[0])).toEqual([{ r: 1 }])
  })
  it('runs once for each item', async () => {
    const ctx = fakeCtx('core.executeWorkflow', { workflowId: W, mode: 'each' }, items({ a: 1 }, { a: 2 }))
    vi.mocked(ctx.helpers.executeWorkflow).mockImplementation(async (_id, its) => [{ json: { got: its[0].json.a } }])
    const out = await run('core.executeWorkflow', ctx)
    expect(ctx.helpers.executeWorkflow).toHaveBeenCalledTimes(2)
    expect(jsons(out[0])).toEqual([{ got: 1 }, { got: 2 }])
    expect(out[0][1].pairedItem).toEqual({ item: 1 })
  })
  it('passes the workflow inputs as the item data', async () => {
    const ctx = ctxWith('core.executeWorkflow', { workflowId: W }, items({ a: 1 }), { workflowInputs: () => ({ name: 'x' }) })
    await run('core.executeWorkflow', ctx)
    expect(ctx.helpers.executeWorkflow).toHaveBeenCalledWith(W, [{ json: { name: 'x' } }], { wait: true })
  })
  it('does not wait: the input items go on', async () => {
    const ctx = fakeCtx('core.executeWorkflow', { workflowId: W, options: { waitForSubWorkflow: false } }, items({ a: 1 }))
    vi.mocked(ctx.helpers.executeWorkflow).mockResolvedValue(null)
    const out = await run('core.executeWorkflow', ctx)
    expect(ctx.helpers.executeWorkflow).toHaveBeenCalledWith(W, expect.anything(), { wait: false })
    expect(jsons(out[0])).toEqual([{ a: 1 }])
  })
  it('does not run a workflow defined in the node', async () => {
    await expect(FLOW_EXECUTORS['core.executeWorkflow'].run(fakeCtx('core.executeWorkflow', { source: 'parameter' }, items({})))).rejects.toThrow(/not supported/)
  })
  it('needs a workflow', async () => {
    await expect(FLOW_EXECUTORS['core.executeWorkflow'].run(fakeCtx('core.executeWorkflow', {}, items({})))).rejects.toThrow(NodeError)
  })
})

describe('core.respondToWebhook', () => {
  const respond = async (config: Record<string, unknown>, ins: Item[] = items({ a: 1 }, { a: 2 }), prep?: (c: ItemsContext) => void) => {
    const ctx = fakeCtx('core.respondToWebhook', config, ins)
    prep?.(ctx)
    const out = await run('core.respondToWebhook', ctx)
    return { ctx, out, sent: vi.mocked(ctx.helpers.respond).mock.calls[0]?.[0] }
  }
  it('answers with the first item', async () => {
    const { out, sent, ctx } = await respond({})
    expect(ctx.helpers.respond).toHaveBeenCalledTimes(1)
    expect(sent).toMatchObject({ status: 200, body: { a: 1 } })
    expect(jsons(out[0])).toEqual([{ a: 1 }, { a: 2 }])
  })
  it('answers with all items, wrapped by responseKey', async () => {
    expect((await respond({ respondWith: 'allIncomingItems' })).sent?.body).toEqual([{ a: 1 }, { a: 2 }])
    expect((await respond({ respondWith: 'allIncomingItems', options: { responseKey: 'data' } })).sent?.body).toEqual({ data: [{ a: 1 }, { a: 2 }] })
  })
  it('answers with JSON, text, or nothing', async () => {
    expect((await respond({ respondWith: 'json', responseBody: '{"ok":true}' })).sent?.body).toEqual({ ok: true })
    expect((await respond({ respondWith: 'json', responseBody: { ok: 1 } })).sent?.body).toEqual({ ok: 1 })
    await expect(respond({ respondWith: 'json', responseBody: '{' })).rejects.toThrow(NodeError)
    const t = (await respond({ respondWith: 'text', responseBody: 'hello' })).sent
    expect(t?.body).toBe('hello')
    expect(t?.headers?.['content-type']).toMatch(/text\/plain/)
    expect((await respond({ respondWith: 'noData' })).sent?.body).toBeUndefined()
  })
  it('sets the code and headers', async () => {
    const { sent } = await respond({ options: { responseCode: 201, responseHeaders: { entries: [{ name: 'X-A', value: '1' }] } } })
    expect(sent).toMatchObject({ status: 201, headers: { 'X-A': '1' } })
  })
  it('redirects', async () => {
    const { sent } = await respond({ respondWith: 'redirect', redirectURL: 'https://example.com/x' })
    expect(sent).toMatchObject({ status: 307, headers: { Location: 'https://example.com/x' } })
    expect((await respond({ respondWith: 'redirect', redirectURL: 'https://example.com/x', options: { responseCode: 302 } })).sent?.status).toBe(302)
    await expect(respond({ respondWith: 'redirect' })).rejects.toThrow(NodeError)
  })
  it('sends a binary file', async () => {
    const bin = { mimeType: 'image/png', data: 'AAAA' }
    const { sent } = await respond({ respondWith: 'binary', inputDataFieldName: 'file' }, [{ json: {}, binary: { file: bin } }])
    expect(sent?.binary).toEqual(bin)
    await expect(respond({ respondWith: 'binary', inputDataFieldName: 'nope' })).rejects.toThrow(/No binary data/)
  })
  it('signs a JWT with a platform secret', async () => {
    const { sent } = await respond({ respondWith: 'jwt', secret: 'MY_SECRET' }, items({ sub: 'u1' }), c => vi.mocked(c.helpers.secret).mockReturnValue('s3cret'))
    const token = (sent?.body as { token: string }).token
    const [h, p, s] = token.split('.')
    expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({ sub: 'u1' })
    expect(s).toBe(createHmac('sha256', 's3cret').update(`${h}.${p}`).digest('base64url'))
    await expect(respond({ respondWith: 'jwt', secret: 'MISSING' })).rejects.toThrow(/secret/)
  })
})

describe('core.executionData', () => {
  it('saves the values and passes items through', async () => {
    const ctx = fakeCtx('core.executionData', { dataToSave: { values: [{ key: 'order', value: 'A1' }, { key: 'n', value: 5 }, { key: '', value: 'skip' }] } }, items({ a: 1 }))
    const out = await run('core.executionData', ctx)
    expect(ctx.helpers.setRunMeta).toHaveBeenCalledWith({ order: 'A1', n: '5' })
    expect(jsons(out[0])).toEqual([{ a: 1 }])
  })
  it('saves nothing when empty', async () => {
    const ctx = fakeCtx('core.executionData', { dataToSave: { values: [] } }, items({}))
    await run('core.executionData', ctx)
    expect(ctx.helpers.setRunMeta).not.toHaveBeenCalled()
  })
})
