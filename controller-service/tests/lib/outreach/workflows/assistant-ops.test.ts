import { describe, it, expect } from 'vitest'
import { applyOps, diffGraphs } from '@controller/lib/outreach/workflows/assistant-ops'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const base = (): WorkflowGraph => ({
  nodes: [
    { id: 'start', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
    { id: 'check', type: 'logic.if', label: 'Check', config: { value: 'a' }, position: { x: 320, y: 0 } },
    { id: 'sw', type: 'logic.switch', config: { value: 'x', cases: ['a', 'b'] }, position: { x: 640, y: 0 } },
    { id: 'voice', type: 'agent.voice', config: {}, position: { x: 960, y: 0 } },
    { id: 'later', type: 'delay', config: { minutes: 5 }, position: { x: 960, y: 200 } },
  ],
  edges: [
    { id: 'e1', from: 'start', fromPort: 'out', to: 'check' },
    { id: 'e2', from: 'check', fromPort: 'true', to: 'sw' },
    { id: 'e3', from: 'sw', fromPort: 'a', to: 'voice' },
  ],
})

describe('applyOps', () => {
  it('updateNode merges config, a null deletes a key, and the label and settings change', () => {
    const r = applyOps(base(), [{ op: 'updateNode', id: 'check', label: 'Is it?', config: { value: 'b', extra: 1 } }, { op: 'updateNode', id: 'check', config: { extra: null }, settings: { timeoutSeconds: 5 } }])
    expect(r.rejected).toEqual([])
    const n = r.graph.nodes.find(x => x.id === 'check')!
    expect(n.label).toBe('Is it?')
    expect(n.config).toEqual({ value: 'b' })
    expect(n.settings).toEqual({ timeoutSeconds: 5 })
  })

  it('drops an edge whose exit disappears with a config change', () => {
    const r = applyOps(base(), [{ op: 'updateNode', id: 'sw', config: { cases: ['b'] } }])
    expect(r.graph.edges.find(e => e.id === 'e3')).toBeUndefined()
    expect(r.applied[0].summary).toContain('connection')
  })

  it('addNode after an exit takes defaults, sits right of its anchor and is wired', () => {
    const r = applyOps(base(), [{ op: 'addNode', type: 'ai.generate', config: { prompt: 'Hi' }, after: { from: 'check', port: 'false' } }])
    const n = r.graph.nodes.find(x => x.id === 'ai_generate')!
    expect(n.config).toMatchObject({ prompt: 'Hi', maxChars: 400 })
    expect(n.position.x).toBeGreaterThan(320)
    expect(r.graph.edges.some(e => e.from === 'check' && e.fromPort === 'false' && e.to === 'ai_generate')).toBe(true)
  })

  it('addNode on a used exit inserts the node between, and a taken id gets a new one', () => {
    const r = applyOps(base(), [{ op: 'addNode', id: 'check', type: 'ai.summarize', after: { from: 'check', port: 'true' } }])
    const id = r.applied[0].node!
    expect(id).not.toBe('check')
    expect(r.graph.edges.some(e => e.from === 'check' && e.fromPort === 'true' && e.to === id)).toBe(true)
    expect(r.graph.edges.some(e => e.from === id && e.fromPort === 'ok' && e.to === 'sw')).toBe(true)
  })

  it('addNode attaches a sub-node to its parent and refuses it elsewhere', () => {
    const ok = applyOps(base(), [{ op: 'addNode', type: 'tool.http', attachTo: { node: 'voice', kind: 'tool' } }])
    expect(ok.graph.edges.find(e => e.kind === 'tool')).toMatchObject({ from: 'tool_http', to: 'voice', fromPort: 'tool' })
    const bad = applyOps(base(), [{ op: 'addNode', type: 'tool.http' }, { op: 'addNode', type: 'tool.http', attachTo: { node: 'check', kind: 'tool' } }])
    expect(bad.rejected).toHaveLength(2)
  })

  it('does not stack new nodes on top of each other', () => {
    const r = applyOps(base(), [
      { op: 'addNode', type: 'ai.generate', after: { from: 'start', port: 'out' } },
      { op: 'addNode', type: 'ai.summarize', after: { from: 'start', port: 'out' } },
    ])
    const [a, b] = r.graph.nodes.slice(-2)
    expect(a.position).not.toEqual(b.position)
  })

  it('rejects an unknown type, a second trigger, a bad exit and a missing node but applies the rest', () => {
    const r = applyOps(base(), [
      { op: 'addNode', type: 'nope.nothing' },
      { op: 'addNode', type: 'trigger.manual' },
      { op: 'addNode', type: 'ai.generate', after: { from: 'check', port: 'maybe' } },
      { op: 'updateNode', id: 'ghost', label: 'x' },
      { op: 'connect', from: 'check', port: 'false', to: 'ghost' },
      { op: 'connect', from: 'check', port: 'sideways', to: 'sw' },
      { op: 'connect', from: 'check', port: 'false', to: 'start' },
      { op: 'removeNode', id: 'ghost' },
      { op: 'disconnect', from: 'check', port: 'false', to: 'sw' },
      { op: 'explode' },
      'junk',
      { op: 'updateNode', id: 'check', label: 'Fine' },
    ])
    expect(r.rejected).toHaveLength(11)
    expect(r.applied).toHaveLength(1)
    expect(r.graph.nodes.find(n => n.id === 'check')?.label).toBe('Fine')
  })

  it('connect adds an edge, replaces the one on that exit and refuses a duplicate', () => {
    const r = applyOps(base(), [{ op: 'connect', from: 'check', port: 'true', to: 'later' }, { op: 'connect', from: 'check', port: 'true', to: 'later' }, { op: 'connect', from: 'check', port: 'false', to: 'voice' }])
    expect(r.rejected.map(x => x.reason)).toEqual(['Already connected', expect.stringContaining('sub-node')])
    const fromTrue = r.graph.edges.filter(e => e.from === 'check' && e.fromPort === 'true')
    expect(fromTrue.map(e => e.to)).toEqual(['later'])
  })

  it('disconnect and removeNode drop edges', () => {
    const r = applyOps(base(), [{ op: 'disconnect', from: 'check', port: 'true', to: 'sw' }, { op: 'removeNode', id: 'sw' }])
    expect(r.rejected).toEqual([])
    expect(r.graph.nodes.map(n => n.id)).not.toContain('sw')
    expect(r.graph.edges.map(e => e.id)).toEqual(['e1'])
  })

  it('never mutates the input', () => {
    const g = base()
    const copy = JSON.stringify(g)
    applyOps(g, [{ op: 'updateNode', id: 'check', config: { value: 'z' } }, { op: 'removeNode', id: 'sw' }, { op: 'addNode', type: 'ai.generate', after: { from: 'check', port: 'false' } }])
    expect(JSON.stringify(g)).toBe(copy)
  })
})

describe('diffGraphs', () => {
  it('lists added, removed and updated nodes with before and after, and edges', () => {
    const before = base()
    const r = applyOps(before, [
      { op: 'updateNode', id: 'check', label: 'Is it?', config: { value: 'b', extra: 'x' } },
      { op: 'removeNode', id: 'voice' },
      { op: 'addNode', type: 'ai.generate', after: { from: 'check', port: 'false' } },
    ])
    const d = diffGraphs(before, r.graph)
    expect(d.addedNodes.map(n => n.id)).toEqual(['ai_generate'])
    expect(d.removedNodes.map(n => n.id)).toEqual(['voice'])
    expect(d.updatedNodes).toHaveLength(1)
    expect(d.updatedNodes[0].fields).toEqual([
      { field: 'label', before: 'Check', after: 'Is it?' },
      { field: 'config.extra', before: null, after: 'x' },
      { field: 'config.value', before: 'a', after: 'b' },
    ])
    expect(d.addedEdges).toEqual([{ from: 'check', port: 'false', to: 'ai_generate', kind: 'main' }])
    expect(d.removedEdges).toEqual([{ from: 'sw', port: 'a', to: 'voice', kind: 'main' }])
  })

  it('ignores positions', () => {
    const a = base()
    const b = base()
    b.nodes[0].position = { x: 9, y: 9 }
    const d = diffGraphs(a, b)
    expect(d.updatedNodes).toEqual([])
  })
})
