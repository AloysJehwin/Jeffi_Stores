// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { coerceRow, coerceValue, exampleRow, groupInputs, humanize, parseInputs, subjectInput, suggestInputs, workflowInputs, INPUT_FIELD_TYPES, type WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import { eventInputs } from '@controller/lib/outreach/workflows/trigger-inputs'
import { declaredInputs, CALLABLE_INPUT_TYPES, INPUT_NAME } from '@controller/lib/outreach/workflows/node-manifest/callable'

const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 } })
const graph = (...nodes: ReturnType<typeof node>[]) => ({ nodes, edges: [] })
const inp = (type: WorkflowInput['type'], over: Partial<WorkflowInput> = {}): WorkflowInput => ({ name: 'x', type, ...over })

describe('coerceValue', () => {
  it('text and long_text are trimmed strings', () => {
    expect(coerceValue(inp('text'), '  hi  ')).toEqual({ value: 'hi' })
    expect(coerceValue(inp('long_text'), ' a\nb ')).toEqual({ value: 'a\nb' })
    expect(coerceValue(inp('text'), 5)).toEqual({ value: '5' })
  })

  it('number', () => {
    expect(coerceValue(inp('number'), '4.6')).toEqual({ value: 4.6 })
    expect(coerceValue(inp('number'), 312)).toEqual({ value: 312 })
    expect(coerceValue(inp('number'), '0')).toEqual({ value: 0 })
    expect(coerceValue(inp('number'), 'abc')).toEqual({ error: 'must be a number' })
    expect(coerceValue(inp('number'), 'Infinity')).toEqual({ error: 'must be a number' })
  })

  it('phone is normalised to +91', () => {
    expect(coerceValue(inp('phone'), '98765 43210')).toEqual({ value: '+919876543210' })
    expect(coerceValue(inp('phone'), '+91 90000 00012')).toEqual({ value: '+919000000012' })
    expect(coerceValue(inp('phone'), '12345')).toEqual({ error: 'not a valid Indian mobile number' })
  })

  it('email and url', () => {
    expect(coerceValue(inp('email'), ' a@b.in ')).toEqual({ value: 'a@b.in' })
    expect(coerceValue(inp('email'), 'a@b')).toHaveProperty('error')
    expect(coerceValue(inp('url'), 'https://x.in/a')).toEqual({ value: 'https://x.in/a' })
    expect(coerceValue(inp('url'), 'ftp://x.in')).toHaveProperty('error')
    expect(coerceValue(inp('url'), 'not a url')).toHaveProperty('error')
  })

  it('select must be one of the options', () => {
    const s = inp('select', { options: ['en', 'hi'] })
    expect(coerceValue(s, ' hi ')).toEqual({ value: 'hi' })
    expect(coerceValue(s, 'ta')).toEqual({ error: 'must be one of: en, hi' })
  })

  it('boolean takes true/false/yes/no/1/0 in any case', () => {
    for (const t of [true, 'true', 'YES', 'Yes', 1, '1']) expect(coerceValue(inp('boolean'), t)).toEqual({ value: true })
    for (const f of [false, 'false', 'No', 0, '0']) expect(coerceValue(inp('boolean'), f)).toEqual({ value: false })
    expect(coerceValue(inp('boolean'), 'maybe')).toEqual({ error: 'must be yes or no' })
  })

  it('date is YYYY-MM-DD and a real day', () => {
    expect(coerceValue(inp('date'), '2026-12-04')).toEqual({ value: '2026-12-04' })
    expect(coerceValue(inp('date'), '04/12/2026')).toHaveProperty('error')
    expect(coerceValue(inp('date'), '2026-02-31')).toHaveProperty('error')
  })

  it('json is an object or array, or a string that parses to one', () => {
    expect(coerceValue(inp('json'), { a: 1 })).toEqual({ value: { a: 1 } })
    expect(coerceValue(inp('json'), '[1,2]')).toEqual({ value: [1, 2] })
    expect(coerceValue(inp('json'), '{"a":1}')).toEqual({ value: { a: 1 } })
    expect(coerceValue(inp('json'), '5')).toHaveProperty('error')
    expect(coerceValue(inp('json'), '{bad')).toHaveProperty('error')
  })
})

describe('coerceRow', () => {
  const schema: WorkflowInput[] = [
    { name: 'phone', type: 'phone', required: true },
    { name: 'business_name', type: 'text', required: true },
    { name: 'rating', type: 'number' },
    { name: 'language', type: 'select', options: ['en', 'hi'], default: 'en' },
    { name: 'vip', type: 'boolean' },
  ]

  it('coerces every declared input and keeps unknown keys, trimming strings', () => {
    const r = coerceRow(schema, { phone: '9876543210', business_name: ' Acme ', rating: '4.6', vip: 'no', notes: ' call me ', n: 3, nested: { a: 1 } })
    expect(r.problems).toEqual([])
    expect(r.data).toEqual({ phone: '+919876543210', business_name: 'Acme', rating: 4.6, language: 'en', vip: false, notes: 'call me', n: 3, nested: { a: 1 } })
  })

  it('a required input that is empty is a problem, every kind of empty', () => {
    for (const empty of [undefined, null, '', '   ']) {
      const r = coerceRow(schema, { phone: empty, business_name: 'x' })
      expect(r.problems).toEqual([{ field: 'phone', message: 'is required' }])
    }
  })

  it('an optional empty input is left out, or takes its default', () => {
    const r = coerceRow(schema, { phone: '9876543210', business_name: 'x', rating: '', language: null, vip: undefined })
    expect(r.data).toEqual({ phone: '+919876543210', business_name: 'x', language: 'en' })
    expect(r.data).not.toHaveProperty('rating')
    expect(r.data).not.toHaveProperty('vip')
  })

  it('collects a problem per bad field and does not store it', () => {
    const r = coerceRow(schema, { phone: '1', business_name: 'x', rating: 'high', language: 'ta' })
    expect(r.problems).toEqual([
      { field: 'phone', message: 'not a valid Indian mobile number' },
      { field: 'rating', message: 'must be a number' },
      { field: 'language', message: 'must be one of: en, hi' },
    ])
    expect(r.data).not.toHaveProperty('rating')
  })

  it('keeps false and 0', () => {
    const r = coerceRow([{ name: 'a', type: 'boolean', required: true }, { name: 'b', type: 'number', required: true }], { a: false, b: 0 })
    expect(r).toEqual({ data: { a: false, b: 0 }, problems: [] })
  })
})

describe('parseInputs', () => {
  it('keeps every field of a good input', () => {
    const raw = [{ name: 'lang', label: ' Language ', type: 'select', required: true, description: ' d ', example: 'en', options: ['en', 'hi', 'en', ''], default: 'en' }]
    expect(parseInputs(raw)).toEqual([{ name: 'lang', label: 'Language', type: 'select', required: true, description: 'd', example: 'en', options: ['en', 'hi'], default: 'en' }])
  })

  it('drops bad or duplicate names, defaults an unknown type to text and caps the description', () => {
    const out = parseInputs([{ name: 'a', type: 'weird' }, { name: 'a', type: 'number' }, { name: '1bad' }, { name: 'ok', description: 'x'.repeat(300) }, null, 'str'])
    expect(out.map(i => [i.name, i.type])).toEqual([['a', 'text'], ['ok', 'text']])
    expect(out[1].description).toHaveLength(200)
  })

  it('caps options at 50 and turns a select without options into text', () => {
    const many = Array.from({ length: 80 }, (_, i) => `o${i}`)
    expect(parseInputs([{ name: 's', type: 'select', options: many }])[0].options).toHaveLength(50)
    expect(parseInputs([{ name: 's', type: 'select' }])).toEqual([{ name: 's', type: 'text' }])
  })

  it('the legacy callable types are the same names, and the callable helpers are the same schema', () => {
    for (const t of ['text', 'number', 'boolean', 'json']) expect(parseInputs([{ name: 'a', type: t }])[0].type).toBe(t)
    expect(declaredInputs({ inputs: [{ name: 'a', type: 'number', required: true }] })).toEqual([{ name: 'a', type: 'number', required: true }])
    expect(CALLABLE_INPUT_TYPES).toBe(INPUT_FIELD_TYPES)
    expect(INPUT_NAME.test('good_1')).toBe(true)
    expect(INPUT_NAME.test('1bad')).toBe(false)
    expect(parseInputs('nope')).toEqual([])
  })
})

describe('form layout: group and highlight', () => {
  it('parseInputs keeps a heading (capped) and a true highlight only', () => {
    const [a, b, c] = parseInputs([
      { name: 'a', type: 'text', group: ' Needed for the call ', highlight: true },
      { name: 'b', type: 'text', group: 'x'.repeat(80), highlight: 'yes' },
      { name: 'c', type: 'text', group: 5 },
    ])
    expect(a).toMatchObject({ group: 'Needed for the call', highlight: true })
    expect(b.group).toHaveLength(60)
    expect(b.highlight).toBeUndefined()
    expect(c.group).toBeUndefined()
  })

  it('groupInputs: inputs without a heading first, then each heading in first-seen order, order kept inside', () => {
    const ins: WorkflowInput[] = [inp('text', { name: 'a', group: 'Need' }), inp('text', { name: 'b' }), inp('text', { name: 'c', group: 'Better' }), inp('text', { name: 'd', group: 'Need' })]
    expect(groupInputs(ins).map(g => [g.group, g.inputs.map(i => i.name)])).toEqual([[null, ['b']], ['Need', ['a', 'd']], ['Better', ['c']]])
    expect(groupInputs([])).toEqual([])
  })
})

describe('suggestInputs', () => {
  it('a channel node needs a phone; every path the nodes read becomes an optional text input', () => {
    const g = graph(
      node('t', 'trigger.manual'),
      node('w', 'whatsapp.text', { text: 'Hi {{input.owner_name}} of {{trigger.data.business_name}} in {{contact.city}}, {{input.owner_name}}' })
    )
    expect(suggestInputs(g)).toEqual([
      { name: 'phone', type: 'phone', required: true },
      { name: 'owner_name', type: 'text' },
      { name: 'business_name', type: 'text' },
      { name: 'city', type: 'text' },
    ])
  })

  it('scans JSONata expressions and nested config values', () => {
    const g = graph(node('t', 'trigger.manual'), node('s', 'set', { values: { a: '{{= $input.rating > 4 ? "hi" : $trigger.data.plan }}', b: ['{{= $contact.tier }}'] } }))
    expect(suggestInputs(g).map(i => i.name)).toEqual(['rating', 'plan', 'tier'])
  })

  it('no channel node and no paths: nothing; phone read by a path is typed phone but optional', () => {
    expect(suggestInputs(graph(node('t', 'trigger.manual')))).toEqual([])
    expect(suggestInputs(graph(node('t', 'trigger.manual'), node('s', 'set', { values: { p: '{{input.phone}}' } })))).toEqual([{ name: 'phone', type: 'phone' }])
  })

  it('ignores other scopes and the trigger node config', () => {
    const g = graph(node('t', 'trigger.manual', { note: '{{input.skipped}}' }), node('s', 'set', { values: { a: '{{nodes.x.out}} {{vars.y}} {{prev.input.z}} {{json.q}}' } }))
    expect(suggestInputs(g)).toEqual([])
  })
})

describe('workflowInputs and subjectInput', () => {
  it('uses the declared inputs of the trigger', () => {
    const inputs = [{ name: 'mobile', type: 'phone', required: true }, { name: 'city', type: 'text' }]
    const g = graph(node('t', 'trigger.manual', { inputs }), node('w', 'whatsapp.text', { text: '{{input.other}}' }))
    expect(workflowInputs(g).map(i => i.name)).toEqual(['mobile', 'city'])
    expect(subjectInput(g)).toBe('mobile')
  })

  it('falls back to the suggestion when nothing is declared', () => {
    const g = graph(node('t', 'trigger.webhook'), node('w', 'whatsapp.text', { text: 'Hi {{input.name}}' }))
    expect(workflowInputs(g).map(i => i.name)).toEqual(['phone', 'name'])
  })

  it('a trigger.event has the fixed fields of its event', () => {
    expect(workflowInputs(graph(node('t', 'trigger.event', { event: 'order.delivered' }))).map(i => i.name)).toEqual(['phone', 'name', 'order', 'checkout', 'product', 'customer'])
    expect(workflowInputs(graph(node('t', 'trigger.event', { event: 'trial.ending' }))).map(i => i.name)).toEqual(['phone', 'owner_name', 'store_name', 'store_slug', 'tenant_id', 'days_left', 'amount'])
    expect(eventInputs('wallet.low').find(i => i.name === 'days_left')?.type).toBe('number')
    expect(eventInputs('order.delivered')[0]).toMatchObject({ name: 'phone', type: 'phone', required: true })
  })

  it('the subject is config.subject when it names a phone input, else the first phone input, else none', () => {
    const inputs = [{ name: 'alt', type: 'phone' }, { name: 'phone', type: 'phone' }, { name: 'city', type: 'text' }]
    expect(subjectInput(graph(node('t', 'trigger.manual', { inputs, subject: 'phone' })))).toBe('phone')
    expect(subjectInput(graph(node('t', 'trigger.manual', { inputs, subject: 'city' })))).toBe('alt')
    expect(subjectInput(graph(node('t', 'trigger.manual', { inputs, subject: 'ghost' })))).toBe('alt')
    expect(subjectInput(graph(node('t', 'trigger.manual', { inputs: [{ name: 'city', type: 'text' }] })))).toBeNull()
    expect(subjectInput(graph(node('t', 'trigger.manual')))).toBeNull()
  })
})

describe('exampleRow and humanize', () => {
  it('prefills from the example, else the default', () => {
    expect(exampleRow([{ name: 'a', type: 'text', example: 'Sweets' }, { name: 'b', type: 'select', options: ['x'], default: 'x' }, { name: 'c', type: 'text' }, { name: 'd', type: 'number', example: '4.6', default: 1 }])).toEqual({ a: 'Sweets', b: 'x', d: '4.6' })
  })

  it('humanises names', () => {
    expect(humanize('google_rating')).toBe('Google rating')
    expect(humanize('businessName')).toBe('Business name')
    expect(humanize('city')).toBe('City')
    expect(humanize('__')).toBe('__')
  })
})
