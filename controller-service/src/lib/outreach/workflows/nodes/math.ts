// A small arithmetic parser for the Math node: numbers, + - * / %, brackets and unary signs. Nothing else is accepted
// and nothing is evaluated as code. Import-free: the canvas validates expressions with it too.

export type MathResult = { ok: true; value: number } | { ok: false; error: string }

const MAX_LENGTH = 200
const MAX_DEPTH = 20
const NUMBER = /^(?:\d+\.?\d*|\.\d+)/

class MathError extends Error {}

/** `1 + 2 * (3 - 1)` and the like. Division or remainder by zero, a stray character or an unbalanced bracket is an error. */
export function evalMath(expression: unknown): MathResult {
  const src = String(expression ?? '').trim()
  if (!src) return { ok: false, error: 'empty_expression' }
  if (src.length > MAX_LENGTH) return { ok: false, error: 'expression_too_long' }
  let i = 0
  let depth = 0
  const skip = () => {
    while (src[i] === ' ' || src[i] === '\t') i++
  }
  const bad = (code: string): never => {
    throw new MathError(code)
  }
  const primary = (): number => {
    skip()
    if (src[i] === '(') {
      if (++depth > MAX_DEPTH) bad('too_deep')
      i++
      const v = expr()
      skip()
      if (src[i] !== ')') bad('unbalanced_brackets')
      i++
      depth--
      return v
    }
    const m = NUMBER.exec(src.slice(i))
    if (!m) bad(i >= src.length ? 'unexpected_end' : 'invalid_character')
    i += m![0].length
    return Number(m![0])
  }
  const unary = (): number => {
    skip()
    if (src[i] === '-' || src[i] === '+') {
      const sign = src[i++] === '-' ? -1 : 1
      if (++depth > MAX_DEPTH) bad('too_deep')
      const v = unary()
      depth--
      return sign * v
    }
    return primary()
  }
  const term = (): number => {
    let v = unary()
    for (;;) {
      skip()
      const op = src[i]
      if (op !== '*' && op !== '/' && op !== '%') return v
      i++
      const r = unary()
      if (op === '*') v *= r
      else {
        if (r === 0) bad('division_by_zero')
        v = op === '/' ? v / r : v % r
      }
    }
  }
  function expr(): number {
    let v = term()
    for (;;) {
      skip()
      const op = src[i]
      if (op !== '+' && op !== '-') return v
      i++
      const r = term()
      v = op === '+' ? v + r : v - r
    }
  }
  try {
    const v = expr()
    skip()
    if (i < src.length) bad(src[i] === ')' ? 'unbalanced_brackets' : 'invalid_character')
    if (!Number.isFinite(v)) return { ok: false, error: 'not_a_finite_number' }
    return { ok: true, value: v }
  } catch (e) {
    if (e instanceof MathError) return { ok: false, error: e.message }
    return { ok: false, error: 'invalid_expression' }
  }
}
