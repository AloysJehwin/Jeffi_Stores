import { describe, expect, it } from 'vitest'
import { diffGraphs, summarizeDiff } from '@controller/lib/outreach/workflows/graph-diff'
import type { WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

const n = (id: string, over: Partial<WorkflowNode> = {}): WorkflowNode => ({ id, type: 'delay', config: { minutes: 5 }, position: { x: 0, y: 0 }, ...over })
const g = (nodes: WorkflowNode[], edges: WorkflowGraph['edges'] = []): WorkflowGraph => ({ nodes, edges })

describe('diffGraphs', () => {
  it('finds nothing in identical graphs, moves aside', () => {
    const d = diffGraphs(g([n('a')]), g([n('a', { position: { x: 90, y: 40 } })]))
    expect(summarizeDiff(d)).toBe('No changes')
  })

  it('lists added and removed nodes', () => {
    const d = diffGraphs(g([n('a'), n('b')]), g([n('a'), n('c')]))
    expect(d.addedNodes.map(x => x.id)).toEqual(['c'])
    expect(d.removedNodes.map(x => x.id)).toEqual(['b'])
  })

  it('names the fields that changed', () => {
    const d = diffGraphs(
      g([n('a', { label: 'Wait' })]),
      g([n('a', { label: 'Pause', config: { minutes: 9 }, disabled: true, settings: { timeoutSeconds: 30 } })])
    )
    expect(d.changedNodes).toEqual([{ id: 'a', label: 'Pause', changes: ['label', 'config.minutes', 'settings', 'disabled'] }])
  })

  it('matches edges by from, port and to and summarizes', () => {
    const e = (id: string, port: string, to: string) => ({ id, from: 'a', fromPort: port, to })
    const d = diffGraphs(g([n('a')], [e('1', 'out', 'b'), e('2', 'yes', 'c')]), g([n('a')], [e('9', 'out', 'b'), e('3', 'no', 'c')]))
    expect(d.addedEdges.map(x => x.fromPort)).toEqual(['no'])
    expect(d.removedEdges.map(x => x.fromPort)).toEqual(['yes'])
    expect(summarizeDiff(d)).toBe('1 connection added, 1 connection removed')
  })
})
