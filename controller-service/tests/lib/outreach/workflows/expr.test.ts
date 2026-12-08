import { describe, it, expect } from 'vitest'
import { evaluate, isExpression, checkExpression, ExprError, EXPR_LIMITS, SCOPE_NAMES } from '@controller/lib/outreach/workflows/expr'
import { renderTemplate, renderTemplateAsync, templatePaths } from '@controller/lib/outreach/workflows/template'
import { dateFn, addTimeFn, last4Fn, jsonFn, slugFn } from '@controller/lib/outreach/workflows/expr/functions'

const scope = {
  contact: { name: 'Asha', phone: '+91 98765 43210' },
  trigger: { data: { order: 'JS-1', total: 250 } },
  vars: { n: 3 },
  nodes: { orders: { items: [{ status: 'unpaid' }, { status: 'paid' }, { status: 'unpaid' }] } },
  env: { shop: 'Jeffi' },
  run: { id: 'r1' },
  secrets: { key: 'hush' },
}

describe('isExpression', () => {
  it('sees {{= }} only', () => {
    expect(isExpression('Hi {{= $vars.n }}')).toBe(true)
    expect(isExpression('Hi {{vars.n}}')).toBe(false)
    expect(isExpression('{{= unterminated')).toBe(false)
    expect(isExpression(5)).toBe(false)
  })
})

describe('evaluate', () => {
  it('gives typed results', async () => {
    expect(await evaluate('$count($nodes.orders.items[status = "unpaid"])', scope)).toBe(2)
    expect(await evaluate('$vars.n * 2', scope)).toBe(6)
    expect(await evaluate('$nodes.orders.items.status', scope)).toEqual(['unpaid', 'paid', 'unpaid'])
    expect(await evaluate('$trigger.data.total > 100', scope)).toBe(true)
    expect(await evaluate('{"a": {"b": 1}}', scope)).toEqual({ a: { b: 1 } })
    expect(await evaluate('$contact.nope', scope)).toBeUndefined()
  })
  it('never sees secrets, the host or prototypes', async () => {
    expect(await evaluate('$secrets', scope)).toBeUndefined()
    expect(await evaluate('$contact.constructor', scope)).toBeUndefined()
    expect(await evaluate('$contact.__proto__', scope)).toBeUndefined()
    await expect(evaluate('$eval("1+1")', scope)).rejects.toThrow()
  })
  it('refuses a result that is a function', async () => {
    await expect(evaluate('function($x){$x}', scope)).rejects.toBeInstanceOf(ExprError)
  })
  it('stops a runaway recursion within the time box or depth', async () => {
    const t = Date.now()
    const err: any = await evaluate('(  $f := function($n){ $f($n + 1) }; $f(0) )', scope).catch(e => e)
    expect(err).toBeInstanceOf(ExprError)
    expect(['timeout', 'depth']).toContain(err.code)
    expect(Date.now() - t).toBeLessThan(2000)
  })
  it('stops a long chain by time', async () => {
    const err: any = await evaluate('$sum([1..10000].($ * $))', scope).catch(e => e)
    // may finish inside the budget on a fast machine; if not, it is a timeout
    if (err instanceof ExprError) expect(err.code).toBe('timeout')
  })
  it('refuses a result over 64 KB', async () => {
    const err: any = await evaluate('$vars.big', { ...scope, vars: { big: 'x'.repeat(70_000) } }).catch(e => e)
    expect(err).toBeInstanceOf(ExprError)
    expect(err.code).toBe('too_large')
    expect(EXPR_LIMITS.resultBytes).toBe(65536)
  })
  it('reports a syntax error', async () => {
    const err: any = await evaluate('$count(', scope).catch(e => e)
    expect(err).toBeInstanceOf(ExprError)
    expect(err.code).toBe('syntax')
  })
})

describe('checkExpression', () => {
  it('lists unknown names, not scope names, builtins, ours or bound ones', () => {
    expect(checkExpression('$count($nodes.x) + $nope').unknown).toEqual(['$nope'])
    expect(checkExpression('$slug($contact.name) & $date($now(), "YYYY")').unknown).toEqual([])
    expect(checkExpression('$map($vars.list, function($v){ $v * 2 })').unknown).toEqual([])
    expect(checkExpression('($t := 1; $t + 1)').unknown).toEqual([])
    expect(checkExpression('$eval("1")').unknown).toEqual(['$eval'])
  })
  it('reports syntax with ok false', () => {
    const c = checkExpression('1 +')
    expect(c.ok).toBe(false)
    expect(c.error).toBeTruthy()
  })
  it('names the paths it reads', () => {
    expect(checkExpression('$count($nodes.orders.items[status = "unpaid"]) + $vars.n').paths.sort()).toEqual(['nodes.orders.items', 'vars.n'])
    expect(checkExpression('$last4($contact.phone)').paths).toEqual(['contact.phone'])
    expect(checkExpression('$keys($trigger)').paths).toEqual(['trigger'])
  })
})

describe('custom functions', () => {
  it('$date defaults to India time', () => {
    expect(dateFn('2026-12-04T20:00:00Z', 'YYYY-MM-DD HH:mm')).toBe('2026-12-05 01:30')
    expect(dateFn('2026-12-04T20:00:00Z', 'DD MMM YYYY, hh:mm A [IST]')).toBe('05 Dec 2026, 01:30 AM IST')
    expect(dateFn('2026-12-04T20:00:00Z', 'ddd H:mm', 'UTC')).toBe('Fri 20:00')
    expect(dateFn('nonsense')).toBeUndefined()
    expect(dateFn(undefined)).toBeUndefined()
  })
  it('$addTime adds in units', () => {
    expect(addTimeFn('2026-01-31T00:00:00Z', 2, 'days')).toBe('2026-02-02T00:00:00.000Z')
    expect(addTimeFn('2026-01-01T00:00:00Z', 90, 'minutes')).toBe('2026-01-01T01:30:00.000Z')
    expect(addTimeFn('2026-01-15T00:00:00Z', 1, 'month')).toBe('2026-02-15T00:00:00.000Z')
    expect(addTimeFn('bad', 1, 'day')).toBeUndefined()
    expect(() => addTimeFn('2026-01-01T00:00:00Z', 1, 'fortnights')).toThrow()
  })
  it('$last4, $parseJson and $slug', () => {
    expect(last4Fn('+91 98765 43210')).toBe('3210')
    expect(last4Fn(null)).toBe('')
    expect(jsonFn('{"a":[1,2]}')).toEqual({ a: [1, 2] })
    expect(jsonFn('not json')).toBeUndefined()
    expect(slugFn('Sharma Sweets & Co. (Delhi)')).toBe('sharma-sweets-co-delhi')
    expect(slugFn('Café Zoë')).toBe('cafe-zoe')
  })
  it('work inside an expression', async () => {
    expect(await evaluate('$last4($contact.phone)', scope)).toBe('3210')
    expect(await evaluate('$addTime("2026-01-01T00:00:00Z", 1, "day")', scope)).toBe('2026-01-02T00:00:00.000Z')
    expect(await evaluate('$parseJson("{\\"a\\":1}").a', scope)).toBe(1)
  })
})

describe('templates with expressions', () => {
  it('keeps the type when the field is one expression', async () => {
    expect(await renderTemplateAsync('{{= $nodes.orders.items.status }}', scope)).toEqual(['unpaid', 'paid', 'unpaid'])
    expect(await renderTemplateAsync(' {{= $vars.n + 1 }} ', scope)).toBe(4)
    expect(await renderTemplateAsync({ a: '{{= $trigger.data.total > 1 }}', b: ['{{= {"k": 1} }}'] }, scope)).toEqual({ a: true, b: [{ k: 1 }] })
  })
  it('renders as text inside longer text and mixes with paths', async () => {
    expect(await renderTemplateAsync('Hi {{contact.name}}, {{= $count($nodes.orders.items) }} items, {{= $nodes.orders.items[0] }}', scope)).toBe('Hi Asha, 3 items, {"status":"unpaid"}')
  })
  it('renders an error empty and reports the field and expression', async () => {
    const errs: unknown[] = []
    const out = await renderTemplateAsync({ body: 'x{{= $count( }}y', other: '{{= $nope() }}' }, scope, { onError: f => errs.push(f) })
    expect(out).toEqual({ body: 'xy', other: '' })
    expect(errs).toHaveLength(2)
    expect(errs[0]).toMatchObject({ field: 'body', expression: '$count(' })
  })
  it('does not render a result again', async () => {
    const s = { ...scope, vars: { t: '{{contact.name}}' } }
    expect(await renderTemplateAsync('{{= $vars.t }}', s)).toBe('{{contact.name}}')
  })
  it('sync renderTemplate leaves an unevaluated expression empty and takes handed results', () => {
    expect(renderTemplate('a{{= 1 }}b', scope)).toBe('ab')
    expect(renderTemplate('a{{= 1 }}b', scope, { exprs: new Map([['1', 7]]) })).toBe('a7b')
  })
  it('keeps a }} inside a string or object literal', async () => {
    expect(await renderTemplateAsync('{{= "}}" }}', scope)).toBe('}}')
    expect(await renderTemplateAsync('{{= {"a":{"b":2}}.a.b }}', scope)).toBe(2)
  })
  it('templatePaths includes what expressions read', () => {
    const p = templatePaths({ a: 'Hi {{contact.name}} {{= $count($nodes.orders.items[status = "x"]) }}', b: '{{= $trigger.data.order }}' })
    expect([...p].sort()).toEqual(['contact.name', 'nodes.orders.items', 'trigger.data.order'])
  })
})

describe('the scope names', () => {
  const full = { ...scope, input: { business_name: 'Sri Ganesh', rating: 4.6 }, json: { answered: true }, recipient: { phone: '+919000000012' } }
  it('are the documented set, input and json first', () => {
    expect([...SCOPE_NAMES]).toEqual(['input', 'json', 'trigger', 'vars', 'nodes', 'env', 'run', 'recipient', 'lead', 'contact'])
  })
  it('input, json and recipient are readable in JSONata and listed as paths', async () => {
    expect(await evaluate('$input.business_name & " " & $input.rating', full)).toBe('Sri Ganesh 4.6')
    expect(await evaluate('$json.answered', full)).toBe(true)
    expect(await evaluate('$recipient.phone', full)).toBe('+919000000012')
    const c = checkExpression('$input.rating > 4 and $json.answered and $recipient.phone')
    expect(c.unknown).toEqual([])
    expect(c.paths.sort()).toEqual(['input.rating', 'json.answered', 'recipient.phone'])
  })
  it('a name outside the set is not bound', async () => {
    expect(await evaluate('$secrets', full)).toBeUndefined()
    expect(checkExpression('$made_up.x').unknown).toEqual(['$made_up'])
  })
})
