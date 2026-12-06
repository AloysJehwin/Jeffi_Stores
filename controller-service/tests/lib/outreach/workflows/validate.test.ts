import { describe, it, expect } from 'vitest'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

const n = (id: string, type: string, config: Record<string, unknown> = {}): WorkflowNode => ({ id, type, config, position: { x: 0, y: 0 } })
const e = (from: string, fromPort: string, to: string): WorkflowEdge => ({ id: `${from}.${fromPort}.${to}`, from, fromPort, to })
const g = (nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowGraph => ({ nodes, edges })
const msgs = (v: ReturnType<typeof validateGraph>) => v.errors.map(x => x.message)

describe('validateGraph', () => {
  it('accepts a trigger that leads to an end', () => {
    const v = validateGraph(g([n('t', 'trigger.manual'), n('x', 'end', { outcome: 'done' })], [e('t', 'out', 'x')]))
    expect(v).toEqual({ ok: true, errors: [], warnings: [] })
  })

  it('needs exactly one trigger', () => {
    expect(msgs(validateGraph(g([n('x', 'end', { outcome: 'a' })], [])))).toContain('Add a trigger: every workflow starts with exactly one')
    const two = validateGraph(g([n('a', 'trigger.manual'), n('b', 'trigger.webhook')], []))
    expect(two.errors.filter(x => x.message === 'Only one trigger is allowed')).toHaveLength(2)
  })

  it('flags unknown node types and missing required fields', () => {
    const v = validateGraph(g([n('t', 'trigger.manual'), n('a', 'made.up'), n('w', 'whatsapp.text', {})], [e('t', 'out', 'w'), e('w', 'ok', 'a')]))
    expect(msgs(v)).toContain('Unknown node type made.up')
    expect(v.errors).toContainEqual({ nodeId: 'w', field: 'text', message: 'Message is required' })
  })

  it('lets a manifest default stand in for an empty required field', () => {
    const v = validateGraph(g([n('t', 'trigger.manual'), n('r', 'wait.reply', {}), n('x', 'end', {})], [e('t', 'out', 'r'), e('r', 'reply', 'x'), e('r', 'timeout', 'x')]))
    expect(v.ok).toBe(true)
  })

  it('checks that edges point at real nodes and real ports', () => {
    const v = validateGraph(g([n('t', 'trigger.manual'), n('x', 'end', {})], [e('t', 'out', 'x'), e('t', 'nope', 'x'), e('t', 'out', 'ghost')]))
    expect(msgs(v)).toEqual(expect.arrayContaining(['Start manually has no exit called "nope"', 'A connection points at a node that is not there']))
  })

  it('refuses two connections from one exit', () => {
    const v = validateGraph(g([n('t', 'trigger.manual'), n('a', 'end', {}), n('b', 'end', {})], [e('t', 'out', 'a'), e('t', 'out', 'b')]))
    expect(msgs(v).some(m => m.includes('Two connections leave the "out" exit'))).toBe(true)
  })

  it('gives end nodes no exits', () => {
    const v = validateGraph(g([n('t', 'trigger.manual'), n('x', 'end', {}), n('y', 'end', {})], [e('t', 'out', 'x'), e('x', 'out', 'y')]))
    expect(msgs(v)).toContain('End ends the run and has no exits')
  })

  it('flags nodes the trigger cannot reach', () => {
    const v = validateGraph(g([n('t', 'trigger.manual'), n('x', 'end', {}), n('lost', 'end', {})], [e('t', 'out', 'x')]))
    expect(v.errors).toContainEqual({ nodeId: 'lost', message: 'This node is not connected to the trigger' })
  })

  it('only warns about an unconnected error or timeout exit', () => {
    const v = validateGraph(
      g([n('t', 'trigger.manual'), n('m', 'whatsapp.text', { text: 'hi' }), n('x', 'end', {})], [e('t', 'out', 'm'), e('m', 'ok', 'x')])
    )
    expect(v.ok).toBe(true)
    expect(v.warnings).toContainEqual({ nodeId: 'm', message: 'The "error" exit goes nowhere; the run will fail there' })
  })

  it('allows a loop that waits and refuses one that spins', () => {
    const ok = validateGraph(g([n('t', 'trigger.manual'), n('d', 'delay', { minutes: 5 }), n('s', 'set', { values: { a: '1' } })], [e('t', 'out', 's'), e('s', 'out', 'd'), e('d', 'out', 's')]))
    expect(ok.ok).toBe(true)
    const spin = validateGraph(g([n('t', 'trigger.manual'), n('a', 'set', { values: { a: '1' } }), n('b', 'set', { values: { b: '2' } })], [e('t', 'out', 'a'), e('a', 'out', 'b'), e('b', 'out', 'a')]))
    expect(msgs(spin)).toContain('This loop never waits. Add a Delay or a wait step inside it')
  })

  it('derives switch and classify exits from their config', () => {
    const v = validateGraph(
      g(
        [n('t', 'trigger.manual'), n('s', 'logic.switch', { value: '{{vars.x}}', cases: ['a', 'b'] }), n('x', 'end', {}), n('y', 'end', {})],
        [e('t', 'out', 's'), e('s', 'a', 'x'), e('s', 'default', 'y'), e('s', 'zzz', 'y')]
      )
    )
    expect(msgs(v)).toContain('Switch has no exit called "zzz"')
    expect(v.errors.filter(x => x.message.includes('"a"') || x.message.includes('"default"'))).toEqual([])
  })

  it('only accepts https URLs in http.request, and tools that may run', () => {
    const v = validateGraph(
      g([n('t', 'trigger.manual'), n('h', 'http.request', { url: 'http://example.com' }), n('c', 'tool', { tool: 'endCall' }), n('x', 'end', {})], [e('t', 'out', 'h'), e('h', 'ok', 'c'), e('c', 'ok', 'x')])
    )
    expect(msgs(v)).toEqual(expect.arrayContaining(['Only https URLs are allowed', 'The tool endCall cannot run in a workflow']))
    const unknown = validateGraph(g([n('t', 'trigger.manual'), n('c', 'tool', { tool: 'nope' }), n('x', 'end', {})], [e('t', 'out', 'c'), e('c', 'ok', 'x')]), { toolNames: ['getOrder'] })
    expect(msgs(unknown)).toContain('Unknown tool nope')
  })

  it('tolerates a malformed graph', () => {
    expect(validateGraph({} as unknown as WorkflowGraph).ok).toBe(false)
  })
})

describe('validateGraph: trigger inputs and the run phone', () => {
  const warns = (v: ReturnType<typeof validateGraph>) => v.warnings.map(x => x.message).filter(m => /is not an input|deprecated/.test(m))
  const flow = (trigger: WorkflowNode, ...mid: WorkflowNode[]) => {
    const nodes = [trigger, ...mid, n('x', 'end', {})]
    return g(nodes, nodes.slice(1).map((node, i) => e(nodes[i].id, nodes[i].type.startsWith('trigger.') ? 'out' : 'ok', node.id)))
  }
  const phone = { name: 'phone', type: 'phone', required: true }

  it('checks the input schema: names, duplicates, types, select options', () => {
    const bad = validateGraph(flow(n('t', 'trigger.manual', { inputs: [{ name: 'a', type: 'text' }, { name: 'a', type: 'text' }, { name: '9x', type: 'text' }, { name: 'c', type: 'nope' }, { name: 'pick', type: 'select' }] })))
    const m = msgs(bad).join(' | ')
    expect(m).toMatch(/listed twice/)
    expect(m).toMatch(/letters, numbers/)
    expect(m).toMatch(/unknown type/)
    expect(m).toMatch(/"pick" needs 1 to 50 choices/)
    expect(validateGraph(flow(n('t', 'trigger.manual', { inputs: [{ name: 'pick', type: 'select', options: ['a', 'b'] }, phone] }))).errors).toEqual([])
  })

  it('the subject must name a phone input', () => {
    const base = [{ name: 'city', type: 'text' }, phone]
    expect(validateGraph(flow(n('t', 'trigger.manual', { inputs: base, subject: 'city' }))).errors).toContainEqual({ nodeId: 't', field: 'subject', message: 'Run is about must be one of the phone inputs' })
    expect(validateGraph(flow(n('t', 'trigger.manual', { inputs: base, subject: 'phone' }))).errors).toEqual([])
  })

  it('a channel node needs To or a phone input on the trigger', () => {
    const noPhone = n('t', 'trigger.manual', { inputs: [{ name: 'city', type: 'text' }] })
    const v = validateGraph(flow(noPhone, n('w', 'whatsapp.text', { text: 'hi' })))
    expect(v.errors).toContainEqual({ nodeId: 'w', field: 'to', message: "Send WhatsApp text: set To, or add a phone input to the trigger and pick it under 'Run is about'" })
    expect(validateGraph(flow(noPhone, n('w', 'whatsapp.text', { text: 'hi', to: '{{input.city}}' }))).errors.filter(x => x.nodeId === 'w')).toEqual([])
    expect(validateGraph(flow(n('t', 'trigger.manual', { inputs: [phone] }), n('w', 'whatsapp.text', { text: 'hi' }))).errors).toEqual([])
  })

  it('a trigger that cannot carry a phone refuses channel nodes without To', () => {
    const sched = n('t', 'trigger.schedule', { mode: 'daily', time: '09:00' })
    expect(validateGraph(flow(sched, n('w', 'whatsapp.text', { text: 'hi' }))).errors.some(x => x.nodeId === 'w' && x.field === 'to')).toBe(true)
    expect(validateGraph(flow(sched, n('w', 'whatsapp.text', { text: 'hi', to: '+919876543210' }))).errors.filter(x => x.nodeId === 'w')).toEqual([])
  })

  it('a webhook with a phone path has a subject', () => {
    const hook = (config: Record<string, unknown>) => validateGraph(flow(n('t', 'trigger.webhook', config), n('w', 'whatsapp.text', { text: 'hi' }))).errors.filter(x => x.nodeId === 'w')
    expect(hook({ phonePath: 'customer.phone', inputs: [{ name: 'order', type: 'text' }] })).toEqual([])
    expect(hook({ inputs: [{ name: 'order', type: 'text' }] })).toHaveLength(1)
  })

  it('warns about an input the trigger does not declare, only when it declares some', () => {
    const t = (config: Record<string, unknown>) => validateGraph(flow(n('t', 'trigger.manual', config), n('d', 'whatsapp.text', { text: 'Hi {{input.name}} {{trigger.data.city}} {{input.phone}}', to: '{{input.phone}}' })))
    expect(warns(t({ inputs: [phone] }))).toEqual(['{{input.name}} is not an input of this workflow, so it will be empty', '{{input.city}} is not an input of this workflow, so it will be empty'])
    expect(warns(t({}))).toEqual([])
  })

  it('warns that contact.* is deprecated, in templates and expressions', () => {
    const w = (config: Record<string, unknown>) => warns(validateGraph(flow(n('t', 'trigger.manual', { inputs: [phone] }), n('d', 'whatsapp.text', { to: '{{input.phone}}', ...config }))))
    expect(w({ text: 'Hi {{contact.business_name}}' })).toContain('contact.* is deprecated: use input.*')
    expect(w({ text: '{{= $contact.city }}' })).toContain('contact.* is deprecated: use input.*')
    expect(w({ text: 'Hi {{input.phone}}' })).not.toContain('contact.* is deprecated: use input.*')
  })

  it('knows the new JSONata names', () => {
    const v = validateGraph(flow(n('t', 'trigger.manual', { inputs: [phone] }), n('d', 'whatsapp.text', { to: '{{input.phone}}', text: '{{= $input.phone & $json.x & $recipient.phone }}' })))
    expect(v.errors).toEqual([])
  })
})

describe('validateGraph: maxBlockedMinutes', () => {
  const withSetting = (v: unknown) => g([n('t', 'trigger.manual'), { ...n('w', 'whatsapp.text', { text: 'hi' }), settings: { maxBlockedMinutes: v as number } }, n('x', 'end', {})], [e('t', 'out', 'w'), e('w', 'ok', 'x')])
  it('takes 1 to 43200 whole minutes', () => {
    expect(msgs(validateGraph(withSetting(1440)))).not.toContain('The longest hold-back must be 1 to 43200 minutes')
    for (const bad of [0, -5, 43201, 1.5]) expect(msgs(validateGraph(withSetting(bad)))).toContain('The longest hold-back must be 1 to 43200 minutes')
  })
})
