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
