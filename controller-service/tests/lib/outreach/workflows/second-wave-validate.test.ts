import { describe, it, expect } from 'vitest'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import { NODE_MANIFEST, nodePorts, nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'

const errorsFor = (type: string, config: Record<string, unknown>) => {
  const graph = {
    nodes: [
      { id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
      { id: 'n', type, config, position: { x: 0, y: 0 } },
    ],
    edges: [{ id: '1', from: 't', fromPort: 'out', to: 'n' }],
  }
  return validateGraph(graph).errors.filter(e => e.nodeId === 'n').map(e => `${e.field}: ${e.message}`)
}

describe('the second wave of nodes is described completely', () => {
  const NEW: Record<string, { category: string; ports: string[]; waits?: boolean }> = {
    'flow.dedupe': { category: 'flow', ports: ['first', 'repeat'] },
    'flow.business_hours': { category: 'flow', ports: ['out'], waits: true },
    'wait.any': { category: 'wait', ports: ['whatsapp.reply', 'timeout'], waits: true },
    'event.emit': { category: 'flow', ports: ['out'] },
    'data.math': { category: 'data', ports: ['ok', 'error'] },
    'data.random': { category: 'data', ports: ['out'] },
    'data.json': { category: 'data', ports: ['ok', 'error'] },
    'ai.score': { category: 'ai', ports: ['hot', 'warm', 'cold', 'error'] },
    'ai.decide': { category: 'ai', ports: ['yes', 'no', 'unsure'] },
    'ai.answer': { category: 'ai', ports: ['answered', 'unsure'] },
    'ai.moderate': { category: 'ai', ports: ['safe', 'abusive', 'spam'] },
    'contact.check': { category: 'contact', ports: ['ok', 'blocked'] },
    'store.payment_link': { category: 'store', ports: ['ok', 'error'] },
    'store.review_request': { category: 'store', ports: ['ok', 'error'] },
    'store.track_shipment': { category: 'store', ports: ['ok', 'error'] },
    'store.product_search': { category: 'store', ports: ['found', 'none', 'error'] },
    'store.product_link': { category: 'store', ports: ['ok', 'error'] },
    'store.checkout_link': { category: 'store', ports: ['ok', 'error'] },
    'store.cod_confirm': { category: 'store', ports: ['ok', 'error'] },
    'support.ticket': { category: 'store', ports: ['ok', 'error'] },
    'human.task': { category: 'people', ports: ['done', 'timeout'], waits: true },
  }

  it.each(Object.entries(NEW))('%s: category, ports, waits, label, description and helped fields', (type, want) => {
    const spec = nodeSpec(type)!
    expect(spec, type).toBeTruthy()
    expect(spec.category).toBe(want.category)
    expect(nodePorts({ type, config: spec.fields.some(f => f.key === 'events') ? { events: ['whatsapp.reply'] } : {} })).toEqual(want.ports)
    expect(!!spec.waits).toBe(!!want.waits)
    expect(spec.label.length).toBeGreaterThan(2)
    expect(spec.description.length).toBeGreaterThan(30)
    for (const f of spec.fields) {
      expect(f.label, `${type}.${f.key}`).toBeTruthy()
      if (f.kind === 'multiselect') expect(f.options?.length, `${type}.${f.key}`).toBeGreaterThan(0)
      if (f.kind === 'multiselect' && Array.isArray(f.default)) for (const d of f.default) expect(f.options!.map(o => o.value)).toContain(d)
    }
  })

  it('every new node has at least one field with help, except those with no fields at all', () => {
    for (const type of Object.keys(NEW)) {
      const spec = NODE_MANIFEST[type]
      if (spec.fields.length) expect(spec.fields.some(f => f.help), type).toBe(true)
    }
  })
})

describe('validation of the second wave', () => {
  it('flow.dedupe: window is a number from zero, the key is short', () => {
    expect(errorsFor('flow.dedupe', { window: 30, key: '{{trigger.data.order}}' })).toEqual([])
    expect(errorsFor('flow.dedupe', { window: -1 })).toEqual(['window: Window (days) must be a number of zero or more'])
    expect(errorsFor('flow.dedupe', { window: 30, key: 'x'.repeat(201) })).toEqual(['key: The key is at most 200 characters'])
  })

  it('flow.business_hours: real days, real times, closing after opening', () => {
    expect(errorsFor('flow.business_hours', { days: ['mon', 'tue'], start: '09:30', end: '18:00' })).toEqual([])
    expect(errorsFor('flow.business_hours', { days: ['mon'], start: '10:00', end: '09:00' })).toEqual(['end: Closing time must be later than the opening time'])
    expect(errorsFor('flow.business_hours', { days: ['mon'], start: '25:00', end: '18:00' })).toEqual(['start: Opening time must look like 09:30'])
    expect(errorsFor('flow.business_hours', { days: ['mon'], start: '10:00', end: 'late' })).toEqual(['end: Closing time must look like 18:00'])
    expect(errorsFor('flow.business_hours', { days: ['someday'], start: '10:00', end: '18:00' })).toEqual(['days: Days has an unknown choice'])
    expect(errorsFor('flow.business_hours', { days: [], start: '10:00', end: '18:00' })).toEqual(['days: Pick at least one day'])
    expect(errorsFor('flow.business_hours', { days: ['mon', 'mon'], start: '10:00', end: '18:00' })).toEqual(['days: "mon" is listed twice'])
    expect(errorsFor('flow.business_hours', {})).toEqual([])
  })

  it('event.emit: a name of letters, numbers, dots, dashes and underscores', () => {
    expect(errorsFor('event.emit', { name: 'helpdesk.closed', data: { a: '1' } })).toEqual([])
    expect(errorsFor('event.emit', { name: 'has space' })).toEqual(['name: An event name uses letters, numbers, dots, dashes and underscores'])
    expect(errorsFor('event.emit', {})).toEqual(['name: Event name is required'])
    expect(errorsFor('event.emit', { name: 'x', data: [1] })).toEqual(['data: Data must be name and value pairs'])
  })

  it('data.math: only arithmetic, a var name, sensible rounding', () => {
    expect(errorsFor('data.math', { expression: '({{vars.total}} - 50) * 1.18', name: 'total2' })).toEqual([])
    expect(errorsFor('data.math', { expression: '(2 + 3) * 4', name: 'x', decimals: 2 })).toEqual([])
    expect(errorsFor('data.math', { expression: '1 / 0', name: 'x' })).toEqual(['expression: That is not a sum: division by zero'])
    expect(errorsFor('data.math', { expression: 'process.exit(1)', name: 'x' })).toEqual(['expression: That is not a sum: invalid character'])
    expect(errorsFor('data.math', { expression: '(1 + 2', name: 'x' })).toEqual(['expression: That is not a sum: unbalanced brackets'])
    expect(errorsFor('data.math', { expression: '1 + 1', name: 'bad name' })).toEqual(['name: Use letters, numbers and underscores'])
    expect(errorsFor('data.math', { expression: '1 + 1' })).toEqual(['name: Save as is required'])
    expect(errorsFor('data.math', { expression: '1 + 1', name: 'x', decimals: 11 })).toEqual(['decimals: Round to a whole number of decimals, up to 10'])
    expect(errorsFor('data.math', { expression: '1 + 1', name: 'x', decimals: 1.5 })).toEqual(['decimals: Round to a whole number of decimals, up to 10'])
  })

  it('data.random: values to pick from, or a range that runs upward', () => {
    expect(errorsFor('data.random', { mode: 'pick', values: ['a', 'b'], name: 'side' })).toEqual([])
    expect(errorsFor('data.random', { mode: 'pick', values: [], name: 'side' })).toEqual(['values: Add at least one value to pick from'])
    expect(errorsFor('data.random', { mode: 'integer', min: 1, max: 6, name: 'die' })).toEqual([])
    expect(errorsFor('data.random', { mode: 'integer', min: 6, max: 1, name: 'die' })).toEqual(['max: To must not be below From'])
    expect(errorsFor('data.random', { mode: 'integer', min: 1.5, max: 6, name: 'die' })).toEqual(['min: The range uses whole numbers'])
    expect(errorsFor('data.random', { mode: 'integer', name: 'die' })).toEqual([])
    expect(errorsFor('data.random', { mode: 'pick', values: ['a'], name: '1bad' })).toEqual(['name: Use letters, numbers and underscores'])
  })

  it('data.json: the right field for the mode', () => {
    expect(errorsFor('data.json', { mode: 'parse', source: '{{nodes.call_api.body}}' })).toEqual([])
    expect(errorsFor('data.json', { mode: 'parse' })).toEqual(['source: The JSON text is required'])
    expect(errorsFor('data.json', { mode: 'stringify', variable: 'order' })).toEqual([])
    expect(errorsFor('data.json', { mode: 'stringify' })).toEqual(['variable: Name the run value to turn into JSON'])
    expect(errorsFor('data.json', { mode: 'parse', source: '{}', name: 'bad name' })).toEqual(['name: Use letters, numbers and underscores'])
  })

  it('ai.score: thresholds in range with warm below hot', () => {
    expect(errorsFor('ai.score', { text: 'x', rubric: 'r' })).toEqual([])
    expect(errorsFor('ai.score', { text: 'x', rubric: 'r', hot: 80, warm: 50, name: 'score' })).toEqual([])
    expect(errorsFor('ai.score', { text: 'x', rubric: 'r', hot: 50, warm: 50 })).toEqual(['warm: Warm must start below hot'])
    expect(errorsFor('ai.score', { text: 'x', rubric: 'r', hot: 120 })).toEqual(['hot: Hot from is 0 to 100'])
    expect(errorsFor('ai.score', { text: 'x', rubric: 'r', hot: 60, warm: 150 })).toEqual(['warm: Warm from is 0 to 100'])
    expect(errorsFor('ai.score', { text: 'x', rubric: 'r', name: 'bad name' })).toEqual(['name: Use letters, numbers and underscores'])
    expect(errorsFor('ai.score', { text: 'x' })).toEqual(['rubric: Rubric is required'])
  })

  it('ai.answer: the confidence bar is 0 to 100', () => {
    expect(errorsFor('ai.answer', { question: 'q', minConfidence: 80 })).toEqual([])
    expect(errorsFor('ai.answer', { question: 'q', minConfidence: 101 })).toEqual(['minConfidence: Confidence is 0 to 100'])
  })

  it('ai.decide needs its question; the other new nodes need nothing beyond their defaults', () => {
    expect(errorsFor('ai.decide', {})).toEqual(['question: Question is required'])
    expect(errorsFor('ai.moderate', {})).toEqual([])
    expect(errorsFor('contact.check', { channel: 'call' })).toEqual([])
    expect(errorsFor('contact.check', { channel: 'pigeon' })).toEqual(['channel: For has an unknown value'])
    expect(errorsFor('human.task', {})).toEqual(['title: What needs doing is required'])
    expect(errorsFor('human.task', { title: 'Call' })).toEqual([])
  })

  it('warns about a wait.any with a single event, and a loop through business hours is allowed', () => {
    const warn = validateGraph({
      nodes: [
        { id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
        { id: 'w', type: 'wait.any', config: { events: ['webhook'], timeoutMinutes: 5 }, position: { x: 0, y: 0 } },
      ],
      edges: [{ id: '1', from: 't', fromPort: 'out', to: 'w' }],
    }).warnings
    expect(warn.some(x => x.nodeId === 'w' && x.field === 'events')).toBe(true)

    const loop = validateGraph({
      nodes: [
        { id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
        { id: 'h', type: 'flow.business_hours', config: {}, position: { x: 0, y: 0 } },
        { id: 'm', type: 'data.math', config: { expression: '1 + 1', name: 'x' }, position: { x: 0, y: 0 } },
      ],
      edges: [
        { id: '1', from: 't', fromPort: 'out', to: 'h' },
        { id: '2', from: 'h', fromPort: 'out', to: 'm' },
        { id: '3', from: 'm', fromPort: 'ok', to: 'h' },
      ],
    })
    expect(loop.errors).toEqual([])
  })
})
