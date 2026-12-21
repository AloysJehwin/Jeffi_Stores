import { describe, expect, it } from 'vitest'
import { inputPaths, nodeSummary } from '@controller/components/outreach/workflows/graph-utils'
import type { WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

const node = (id: string, type: string, config: Record<string, unknown> = {}): WorkflowNode => ({ id, type, config, position: { x: 0, y: 0 } })
const edge = (from: string, to: string, fromPort = 'out') => ({ id: `e_${from}_${fromPort}_${to}`, from, fromPort, to })

const graph: WorkflowGraph = {
  nodes: [
    node('t', 'trigger.manual', { inputs: [{ name: 'phone', type: 'phone', label: 'Phone' }, { name: 'business_name', type: 'text' }] }),
    node('call', 'call.place', { skillId: 'a1' }),
    node('msg', 'whatsapp.text', { text: 'hi' }),
  ],
  edges: [edge('t', 'call'), edge('call', 'msg', 'answered')],
}

describe('inputPaths', () => {
  it('lists the declared inputs with their labels, then vars and the run id', () => {
    const paths = inputPaths(graph)
    expect(paths.slice(0, 2)).toEqual([
      { label: 'Phone', path: '{{input.phone}}' },
      { label: 'Business name', path: '{{input.business_name}}' },
    ])
    expect(paths.slice(-2).map(p => p.path)).toEqual(['{{vars.}}', '{{run.id}}'])
    expect(paths.some(p => p.path.startsWith('{{json.') || p.path.startsWith('{{nodes.'))).toBe(false)
  })

  it('offers the ready-made flags and the ones the graph declares, for a run about a lead', () => {
    const out = node('out', 'structured_output', { fields: [{ name: 'budget', type: 'string', values: ['low', 'high'] }, { name: 'mood', type: 'string', values: ['calm'] }, { name: 'city', type: 'string' }] })
    const flags = inputPaths({ ...graph, nodes: [...graph.nodes, out] }).filter(p => p.path.startsWith('{{lead.flags.'))
    expect(flags.map(p => p.path)).toEqual(['interest', 'mood', 'decision_maker', 'objection', 'follow_up', 'budget'].map(f => `{{lead.flags.${f}}}`))
    expect(flags[0].label).toBe('Lead flag: Interest')
  })

  it('adds the previous node as json and every earlier node as nodes.<id>', () => {
    const paths = inputPaths(graph, 'msg').map(p => p.path)
    expect(paths).toContain('{{json.status}}')
    expect(paths).toContain('{{nodes.call.status}}')
    expect(paths.indexOf('{{input.phone}}')).toBeLessThan(paths.indexOf('{{json.status}}'))
    expect(paths.some(p => p.startsWith('{{nodes.t.'))).toBe(false)
    expect(paths.some(p => p.startsWith('{{nodes.msg.'))).toBe(false)
  })

  it('has no upstream paths for the first node after the trigger', () => {
    expect(inputPaths(graph, 'call').some(p => p.path.startsWith('{{json.') || p.path.startsWith('{{nodes.'))).toBe(false)
  })

  it('survives a loop without repeating nodes', () => {
    const loop: WorkflowGraph = { ...graph, edges: [...graph.edges, edge('msg', 'call')] }
    const paths = inputPaths(loop, 'msg').map(p => p.path)
    expect(new Set(paths).size).toBe(paths.length)
  })
})

describe('nodeSummary', () => {
  it('call.place names the number and the agent', () => {
    expect(nodeSummary(node('c', 'call.place', { to: '{{input.phone}}', skillId: 'a1' }), { agents: { a1: 'Showcase agent' } })).toBe('Call {{input.phone}} with Showcase agent')
    expect(nodeSummary(node('c', 'call.place', { skillId: 'a1' }), { agents: { a1: 'Showcase agent' } })).toBe("Call the run's phone with Showcase agent")
    expect(nodeSummary(node('c', 'call.place'))).toBe("Call the run's phone")
  })

  it('a trigger with inputs counts them', () => {
    expect(nodeSummary(graph.nodes[0])).toBe('2 inputs')
    expect(nodeSummary(node('t', 'trigger.manual'))).toBe('')
  })

  it('keeps the older summaries', () => {
    expect(nodeSummary(node('d', 'delay', { minutes: 5 }))).toBe('5 min')
    expect(nodeSummary(node('x', 'nope'))).toBe('')
  })
})
