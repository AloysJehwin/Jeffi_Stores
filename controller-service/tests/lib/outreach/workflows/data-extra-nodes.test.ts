import { describe, it, expect, vi, afterEach } from 'vitest'

import { dataJson, dataMath, dataRandom } from '@controller/lib/outreach/workflows/nodes/data-extra'

const ctx = (config: Record<string, unknown>, vars: Record<string, unknown> = {}) => ({ config, scope: { vars, nodes: {}, trigger: {}, contact: {} } }) as any

afterEach(() => vi.restoreAllMocks())

describe('data.math', () => {
  it('works out the sum into the named var and the output', async () => {
    const r: any = await dataMath.execute(ctx({ expression: '(499 - 50) * 2', name: 'total' }))
    expect(r).toEqual({ kind: 'next', port: 'ok', vars: { total: 898 }, output: { ok: true, result: 898 } })
  })

  it('rounds to the decimals asked for', async () => {
    const r: any = await dataMath.execute(ctx({ expression: '10 / 3', name: 'third', decimals: 2 }))
    expect(r.vars).toEqual({ third: 3.33 })
    expect(((await dataMath.execute(ctx({ expression: '10 / 3', name: 'third', decimals: '' }))) as any).vars.third).toBeCloseTo(3.3333333, 5)
    expect(((await dataMath.execute(ctx({ expression: '2.5', name: 'x', decimals: 0 }))) as any).vars.x).toBe(3)
  })

  it('takes the error exit for division by zero, a non-sum, an empty template var or a bad name', async () => {
    expect(await dataMath.execute(ctx({ expression: '1 / 0', name: 'x' }))).toEqual({ kind: 'next', port: 'error', output: { ok: false, error: 'division_by_zero' } })
    expect(await dataMath.execute(ctx({ expression: 'process.exit(1)', name: 'x' }))).toMatchObject({ port: 'error', output: { error: 'invalid_character' } })
    expect(await dataMath.execute(ctx({ expression: ' * 2', name: 'x' }))).toMatchObject({ port: 'error' })
    expect(await dataMath.execute(ctx({ expression: '1 + 1', name: 'bad name' }))).toMatchObject({ port: 'error', output: { error: 'invalid_name' } })
    expect(await dataMath.execute(ctx({ expression: '1 + 1', name: '__proto__' }))).toMatchObject({ port: 'error', output: { error: 'invalid_name' } })
    expect(await dataMath.execute(ctx({ expression: '1 + 1', name: 'x', decimals: 99 }))).toMatchObject({ port: 'error', output: { error: 'invalid_decimals' } })
  })
})

describe('data.random', () => {
  it('picks one of the values', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    expect(await dataRandom.execute(ctx({ mode: 'pick', values: ['a', ' b ', 'c', 'a', ''], name: 'side' }))).toEqual({ kind: 'next', port: 'out', vars: { side: 'c' }, output: { value: 'c' } })
    vi.spyOn(Math, 'random').mockReturnValue(0)
    expect(((await dataRandom.execute(ctx({ mode: 'pick', values: ['a', 'b'], name: 'side' }))) as any).vars.side).toBe('a')
  })

  it('draws a whole number in the range, both ends included', async () => {
    const spy = vi.spyOn(Math, 'random')
    spy.mockReturnValue(0)
    expect(((await dataRandom.execute(ctx({ mode: 'integer', min: 5, max: 8, name: 'n' }))) as any).vars.n).toBe(5)
    spy.mockReturnValue(0.999999)
    expect(((await dataRandom.execute(ctx({ mode: 'integer', min: 5, max: 8, name: 'n' }))) as any).vars.n).toBe(8)
    spy.mockReturnValue(0.5)
    expect(((await dataRandom.execute(ctx({ mode: 'integer', name: 'n' }))) as any).vars.n).toBe(51)
  })

  it('stays inside the range over many draws', async () => {
    for (let i = 0; i < 200; i++) {
      const n = ((await dataRandom.execute(ctx({ mode: 'integer', min: -2, max: 2, name: 'n' }))) as any).vars.n
      expect(Number.isInteger(n) && n >= -2 && n <= 2).toBe(true)
    }
  })

  it('fails the run for a config that cannot work (validation catches these first)', async () => {
    expect(await dataRandom.execute(ctx({ mode: 'pick', values: [], name: 'x' }))).toEqual({ kind: 'fail', error: 'no_values' })
    expect(await dataRandom.execute(ctx({ mode: 'integer', min: 9, max: 1, name: 'x' }))).toEqual({ kind: 'fail', error: 'invalid_range' })
    expect(await dataRandom.execute(ctx({ mode: 'integer', min: 1.5, max: 3, name: 'x' }))).toEqual({ kind: 'fail', error: 'invalid_range' })
    expect(await dataRandom.execute(ctx({ mode: 'pick', values: ['a'], name: '1x' }))).toEqual({ kind: 'fail', error: 'invalid_name' })
  })
})

describe('data.json: parse', () => {
  it('spreads a JSON object into one var per key', async () => {
    const r: any = await dataJson.execute(ctx({ mode: 'parse', source: '{"city":"Pune","age":30,"nested":{"a":1},"bad key":1,"__proto__":{"x":1}}' }))
    expect(r.port).toBe('ok')
    expect(r.vars).toEqual({ city: 'Pune', age: 30, nested: { a: 1 } })
    expect(Object.getPrototypeOf(r.vars)).toBe(Object.prototype)
    expect(r.output).toEqual({ city: 'Pune', age: 30, nested: { a: 1 }, ok: true })
  })

  it('keeps the whole value under the name when one is given, whatever its shape', async () => {
    expect(await dataJson.execute(ctx({ mode: 'parse', source: '[1,2,3]', name: 'items' }))).toEqual({ kind: 'next', port: 'ok', vars: { items: [1, 2, 3] }, output: { ok: true, value: [1, 2, 3] } })
    expect(((await dataJson.execute(ctx({ mode: 'parse', source: '42', name: 'n' }))) as any).vars).toEqual({ n: 42 })
    expect(((await dataJson.execute(ctx({ mode: 'parse', source: '{"a":1}', name: 'whole' }))) as any).vars).toEqual({ whole: { a: 1 } })
  })

  it('takes the error exit for bad JSON, a non-object without a name, no source or a huge one', async () => {
    expect(await dataJson.execute(ctx({ mode: 'parse', source: '{nope' }))).toEqual({ kind: 'next', port: 'error', output: { ok: false, error: 'invalid_json' } })
    expect(await dataJson.execute(ctx({ mode: 'parse', source: '[1]' }))).toMatchObject({ port: 'error', output: { error: 'name_required' } })
    expect(await dataJson.execute(ctx({ mode: 'parse', source: '"text"' }))).toMatchObject({ port: 'error', output: { error: 'name_required' } })
    expect(await dataJson.execute(ctx({ mode: 'parse', source: '  ' }))).toMatchObject({ port: 'error', output: { error: 'no_source' } })
    expect(await dataJson.execute(ctx({ mode: 'parse', source: JSON.stringify({ a: 'x'.repeat(30_000) }) }))).toMatchObject({ port: 'error', output: { error: 'too_large' } })
    expect(await dataJson.execute(ctx({ mode: 'parse', source: `[${'0,'.repeat(50_001)}0]` }))).toMatchObject({ port: 'error', output: { error: 'too_large' } })
  })
})

describe('data.json: stringify', () => {
  it('turns a run value into JSON text, under the name or <value>_json', async () => {
    const vars = { order: { number: 'JS-1', items: [{ sku: 'a' }] }, note: 'hi' }
    expect(await dataJson.execute(ctx({ mode: 'stringify', variable: 'order', name: 'payload' }, vars))).toEqual({
      kind: 'next',
      port: 'ok',
      vars: { payload: '{"number":"JS-1","items":[{"sku":"a"}]}' },
      output: { ok: true, json: '{"number":"JS-1","items":[{"sku":"a"}]}' },
    })
    expect(((await dataJson.execute(ctx({ mode: 'stringify', variable: 'vars.order.items' }, vars))) as any).vars).toEqual({ order_json: '[{"sku":"a"}]' })
    expect(((await dataJson.execute(ctx({ mode: 'stringify', variable: 'note' }, vars))) as any).output.json).toBe('"hi"')
  })

  it('takes the error exit for a value that is not there, or too big', async () => {
    expect(await dataJson.execute(ctx({ mode: 'stringify', variable: 'nope' }, {}))).toEqual({ kind: 'next', port: 'error', output: { ok: false, error: 'unknown_variable' } })
    expect(await dataJson.execute(ctx({ mode: 'stringify', variable: '' }, {}))).toMatchObject({ port: 'error', output: { error: 'no_variable' } })
    expect(await dataJson.execute(ctx({ mode: 'stringify', variable: 'big' }, { big: 'x'.repeat(21_000) }))).toMatchObject({ port: 'error', output: { error: 'too_large' } })
  })
})
