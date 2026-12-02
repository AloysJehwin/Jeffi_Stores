import { describe, it, expect } from 'vitest'
import { evalMath } from '@controller/lib/outreach/workflows/nodes/math'

const value = (expr: string) => {
  const r = evalMath(expr)
  if (!r.ok) throw new Error(`${expr}: ${r.error}`)
  return r.value
}
const error = (expr: unknown) => {
  const r = evalMath(expr)
  if (r.ok) throw new Error(`${String(expr)} should not parse, gave ${r.value}`)
  return r.error
}

describe('evalMath: arithmetic', () => {
  it('does the four operations and remainder', () => {
    expect(value('1 + 2')).toBe(3)
    expect(value('7 - 10')).toBe(-3)
    expect(value('6 * 7')).toBe(42)
    expect(value('9 / 2')).toBe(4.5)
    expect(value('17 % 5')).toBe(2)
  })

  it('multiplies and divides before adding and subtracting, left to right', () => {
    expect(value('2 + 3 * 4')).toBe(14)
    expect(value('2 * 3 + 4')).toBe(10)
    expect(value('20 - 6 / 2 * 3')).toBe(11)
    expect(value('100 / 10 / 5')).toBe(2)
    expect(value('10 - 4 - 3')).toBe(3)
    expect(value('7 + 10 % 4 * 2')).toBe(11)
  })

  it('brackets change the order, and nest', () => {
    expect(value('(2 + 3) * 4')).toBe(20)
    expect(value('2 * (3 + (4 - 1)) * 2')).toBe(24)
    expect(value('((((1))))')).toBe(1)
  })

  it('reads decimals, signs and a missing space', () => {
    expect(value('1.5 + .5')).toBe(2)
    expect(value('3.')).toBe(3)
    expect(value('-5 + 2')).toBe(-3)
    expect(value('2 * -3')).toBe(-6)
    expect(value('- - 4')).toBe(4)
    expect(value('+7')).toBe(7)
    expect(value('-(2 + 3)')).toBe(-5)
    expect(value('2*3+1')).toBe(7)
    expect(value('  8  /  4  ')).toBe(2)
  })

  it('works out a price with tax the way a template renders it', () => {
    expect(value('(499 - 50) * 1.18')).toBeCloseTo(529.82, 5)
  })
})

describe('evalMath: errors', () => {
  it('refuses to divide by zero, also inside brackets and for the remainder', () => {
    expect(error('1 / 0')).toBe('division_by_zero')
    expect(error('5 % 0')).toBe('division_by_zero')
    expect(error('4 / (2 - 2)')).toBe('division_by_zero')
    expect(error('1 / 0.0')).toBe('division_by_zero')
  })

  it('refuses an empty, blank or non-text expression', () => {
    expect(error('')).toBe('empty_expression')
    expect(error('   ')).toBe('empty_expression')
    expect(error(undefined)).toBe('empty_expression')
    expect(error(null)).toBe('empty_expression')
  })

  it('refuses broken syntax', () => {
    expect(error('1 +')).toBe('unexpected_end')
    expect(error('* 3')).toBe('invalid_character')
    expect(error('1 2')).toBe('invalid_character')
    expect(error('(1 + 2')).toBe('unbalanced_brackets')
    expect(error('1 + 2)')).toBe('unbalanced_brackets')
    expect(error('()')).toBe('invalid_character')
    expect(error('1 ** 2')).toBe('invalid_character')
  })

  it('refuses anything that is not arithmetic, and never evaluates it', () => {
    const g = globalThis as Record<string, unknown>
    g.__mathPwned = false
    for (const bad of [
      'process.exit(1)',
      'constructor',
      '__proto__',
      'globalThis.__mathPwned = true',
      '(() => { globalThis.__mathPwned = true })()',
      'alert(1)',
      '1; 2',
      '1, 2',
      'Math.max(1, 2)',
      '2 ^ 3',
      '2 ** 3',
      '1e3',
      '0x10',
      '1_000',
      '1,000',
      '"1" + 2',
      "'a'",
      '`1`',
      '${1}',
      '{{vars.total}}',
      'NaN',
      'Infinity',
      'true',
      '5 > 3',
      '5 == 5',
      '5 ? 1 : 2',
      '!1',
      '~1',
      '1 & 1',
      '[1]',
      '\n1 + 1\n2',
    ]) {
      expect(evalMath(bad).ok, bad).toBe(false)
    }
    expect(g.__mathPwned).toBe(false)
    delete g.__mathPwned
  })

  it('limits the length and the depth of an expression', () => {
    expect(error('1+'.repeat(150) + '1')).toBe('expression_too_long')
    expect(error('('.repeat(25) + '1' + ')'.repeat(25))).toBe('too_deep')
    expect(error('-'.repeat(40) + '1')).toBe('too_deep')
    expect(value('('.repeat(15) + '1' + ')'.repeat(15))).toBe(1)
  })
})
