import { describe, expect, it } from 'vitest'
import { evaluateFilter, FILTER_OPERATORS, type FilterType } from '@controller/lib/outreach/workflows/items/filter'
import { NodeError } from '@controller/lib/outreach/workflows/items/errors'

const cond = (type: FilterType, operation: string, leftValue: unknown, rightValue?: unknown) => ({ leftValue, rightValue, operator: { type, operation } })
const check = (type: FilterType, operation: string, left: unknown, right: unknown, opts = {}) => evaluateFilter({ combinator: 'and', conditions: [cond(type, operation, left, right)] }, opts)

describe('evaluateFilter: string', () => {
  const rows: [string, unknown, unknown, boolean][] = [
    ['exists', 'a', undefined, true],
    ['exists', null, undefined, false],
    ['notExists', undefined, undefined, true],
    ['empty', '', undefined, true],
    ['empty', 'a', undefined, false],
    ['notEmpty', 'a', undefined, true],
    ['equals', 'abc', 'abc', true],
    ['equals', 'abc', 'abd', false],
    ['notEquals', 'abc', 'abd', true],
    ['contains', 'hello world', 'lo w', true],
    ['notContains', 'hello', 'z', true],
    ['startsWith', 'hello', 'he', true],
    ['notStartsWith', 'hello', 'he', false],
    ['endsWith', 'hello', 'llo', true],
    ['notEndsWith', 'hello', 'llo', false],
    ['regex', 'abc123', '/\\d+$/', true],
    ['regex', 'abc', '^\\d+$', false],
    ['notRegex', 'abc', '/\\d/', true],
  ]
  it.each(rows)('%s(%j, %j) = %s', (op, l, r, want) => expect(check('string', op, l, r)).toBe(want))
  it('ignores case on request', () => {
    expect(check('string', 'equals', 'ABC', 'abc')).toBe(false)
    expect(check('string', 'equals', 'ABC', 'abc', { ignoreCase: true })).toBe(true)
    expect(check('string', 'contains', 'ABC', 'b', { ignoreCase: true })).toBe(true)
    expect(check('string', 'regex', 'ABC', '/b/', { ignoreCase: true })).toBe(true)
  })
  it('honours options.caseSensitive false', () => {
    expect(evaluateFilter({ options: { caseSensitive: false }, conditions: [cond('string', 'equals', 'A', 'a')] }, {})).toBe(true)
  })
  it('rejects a bad regex', () => expect(() => check('string', 'regex', 'a', '(')).toThrow(NodeError))
})

describe('evaluateFilter: number', () => {
  const rows: [string, unknown, unknown, boolean][] = [
    ['exists', 0, undefined, true],
    ['notExists', null, undefined, true],
    ['empty', null, undefined, true],
    ['notEmpty', 3, undefined, true],
    ['equals', 5, 5, true],
    ['notEquals', 5, 6, true],
    ['gt', 6, 5, true],
    ['gt', 5, 5, false],
    ['lt', 4, 5, true],
    ['gte', 5, 5, true],
    ['lte', 5, 5, true],
    ['lte', 6, 5, false],
  ]
  it.each(rows)('%s(%j, %j) = %s', (op, l, r, want) => expect(check('number', op, l, r)).toBe(want))
  it('throws on a wrong type in strict mode', () => {
    expect(() => check('number', 'equals', 'abc', 1)).toThrow(/Wrong type: 'abc' is not a number/)
    expect(() => check('number', 'equals', '5', 5)).toThrow(NodeError)
  })
  it('converts in loose mode', () => {
    expect(check('number', 'equals', '5', 5, { looseTypeValidation: true })).toBe(true)
    expect(() => check('number', 'equals', 'abc', 5, { looseTypeValidation: true })).toThrow(NodeError)
  })
  it('reads options.typeValidation loose', () => {
    expect(evaluateFilter({ options: { typeValidation: 'loose' }, conditions: [cond('number', 'gt', '6', '5')] }, {})).toBe(true)
  })
})

describe('evaluateFilter: dateTime', () => {
  const a = '2026-01-01T00:00:00Z'
  const b = '2026-06-01T00:00:00Z'
  const rows: [string, unknown, unknown, boolean][] = [
    ['exists', a, undefined, true],
    ['notExists', undefined, undefined, true],
    ['empty', null, undefined, true],
    ['notEmpty', a, undefined, true],
    ['equals', a, '2026-01-01T05:30:00+05:30', true],
    ['notEquals', a, b, true],
    ['after', b, a, true],
    ['before', a, b, true],
    ['afterOrEquals', a, a, true],
    ['beforeOrEquals', b, a, false],
  ]
  it.each(rows)('%s(%j, %j) = %s', (op, l, r, want) => expect(check('dateTime', op, l, r)).toBe(want))
  it('accepts Date objects', () => expect(check('dateTime', 'before', new Date(a), new Date(b))).toBe(true))
  it('is strict about junk, loose converts', () => {
    expect(() => check('dateTime', 'after', 'yesterday', a)).toThrow(NodeError)
    expect(() => check('dateTime', 'after', 1767225600000, a)).toThrow(NodeError)
    expect(check('dateTime', 'equals', 1767225600000, a, { looseTypeValidation: true })).toBe(true)
  })
})

describe('evaluateFilter: boolean', () => {
  const rows: [string, unknown, unknown, boolean][] = [
    ['exists', false, undefined, true],
    ['notExists', null, undefined, true],
    ['empty', null, undefined, true],
    ['notEmpty', false, undefined, true],
    ['true', true, undefined, true],
    ['true', false, undefined, false],
    ['false', false, undefined, true],
    ['equals', true, true, true],
    ['notEquals', true, false, true],
  ]
  it.each(rows)('%s(%j, %j) = %s', (op, l, r, want) => expect(check('boolean', op, l, r)).toBe(want))
  it('converts in loose mode only', () => {
    expect(() => check('boolean', 'true', 'true', undefined)).toThrow(NodeError)
    expect(check('boolean', 'true', 'true', undefined, { looseTypeValidation: true })).toBe(true)
    expect(check('boolean', 'false', 0, undefined, { looseTypeValidation: true })).toBe(true)
  })
})

describe('evaluateFilter: array', () => {
  const arr = ['a', 'b', 'c']
  const rows: [string, unknown, unknown, boolean][] = [
    ['exists', arr, undefined, true],
    ['notExists', undefined, undefined, true],
    ['empty', [], undefined, true],
    ['notEmpty', arr, undefined, true],
    ['contains', arr, 'b', true],
    ['contains', arr, 'z', false],
    ['notContains', arr, 'z', true],
    ['lengthEquals', arr, 3, true],
    ['lengthNotEquals', arr, 2, true],
    ['lengthGt', arr, 2, true],
    ['lengthLt', arr, 4, true],
    ['lengthGte', arr, 3, true],
    ['lengthLte', arr, 2, false],
  ]
  it.each(rows)('%s(%j, %j) = %s', (op, l, r, want) => expect(check('array', op, l, r)).toBe(want))
  it('compares objects deeply', () => expect(check('array', 'contains', [{ a: 1 }], { a: 1 })).toBe(true))
  it('throws for a non-array strictly, parses JSON loosely', () => {
    expect(() => check('array', 'empty', 'x', undefined)).toThrow(/Wrong type/)
    expect(check('array', 'lengthEquals', '[1,2]', 2, { looseTypeValidation: true })).toBe(true)
  })
})

describe('evaluateFilter: object', () => {
  const rows: [string, unknown, boolean][] = [
    ['exists', {}, true],
    ['notExists', undefined, true],
    ['empty', {}, true],
    ['empty', { a: 1 }, false],
    ['notEmpty', { a: 1 }, true],
  ]
  it.each(rows)('%s(%j) = %s', (op, l, want) => expect(check('object', op, l, undefined)).toBe(want))
  it('rejects arrays and strings strictly', () => {
    expect(() => check('object', 'empty', [], undefined)).toThrow(NodeError)
    expect(check('object', 'notEmpty', '{"a":1}', undefined, { looseTypeValidation: true })).toBe(true)
  })
})

describe('evaluateFilter: combinators and errors', () => {
  const yes = cond('number', 'equals', 1, 1)
  const no = cond('number', 'equals', 1, 2)
  it('and / or', () => {
    expect(evaluateFilter({ combinator: 'and', conditions: [yes, no] }, {})).toBe(false)
    expect(evaluateFilter({ combinator: 'or', conditions: [yes, no] }, {})).toBe(true)
    expect(evaluateFilter({ combinator: 'or', conditions: [no, no] }, {})).toBe(false)
  })
  it('no conditions pass', () => {
    expect(evaluateFilter({ combinator: 'and', conditions: [] }, {})).toBe(true)
    expect(evaluateFilter(undefined, {})).toBe(true)
  })
  it('rejects an unknown operation', () => expect(() => check('string', 'nope', 'a', 'b')).toThrow(/Unknown operator/))
})

describe('FILTER_OPERATORS', () => {
  it('lists every operation per type', () => {
    const values = (t: FilterType) => FILTER_OPERATORS[t].map(o => o.value)
    expect(values('string')).toEqual(['exists', 'notExists', 'empty', 'notEmpty', 'equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'notStartsWith', 'endsWith', 'notEndsWith', 'regex', 'notRegex'])
    expect(values('number')).toEqual(['exists', 'notExists', 'empty', 'notEmpty', 'equals', 'notEquals', 'gt', 'lt', 'gte', 'lte'])
    expect(values('dateTime')).toEqual(['exists', 'notExists', 'empty', 'notEmpty', 'equals', 'notEquals', 'after', 'before', 'afterOrEquals', 'beforeOrEquals'])
    expect(values('boolean')).toEqual(['exists', 'notExists', 'empty', 'notEmpty', 'true', 'false', 'equals', 'notEquals'])
    expect(values('array')).toEqual(['exists', 'notExists', 'empty', 'notEmpty', 'contains', 'notContains', 'lengthEquals', 'lengthNotEquals', 'lengthGt', 'lengthLt', 'lengthGte', 'lengthLte'])
    expect(values('object')).toEqual(['exists', 'notExists', 'empty', 'notEmpty'])
  })
  it('marks single-value operators', () => {
    expect(FILTER_OPERATORS.string.find(o => o.value === 'empty')?.singleValue).toBe(true)
    expect(FILTER_OPERATORS.boolean.find(o => o.value === 'true')?.singleValue).toBe(true)
    expect(FILTER_OPERATORS.string.find(o => o.value === 'equals')?.singleValue).toBeUndefined()
  })
  it('every listed operation evaluates', () => {
    for (const [type, ops] of Object.entries(FILTER_OPERATORS) as [FilterType, { value: string }[]][]) {
      const sample: Record<FilterType, [unknown, unknown]> = { string: ['a', 'a'], number: [1, 1], dateTime: ['2026-01-01', '2026-01-01'], boolean: [true, true], array: [[1], 1], object: [{}, undefined] }
      for (const o of ops) expect(() => check(type, o.value, sample[type][0], sample[type][1])).not.toThrow()
    }
  })
})
