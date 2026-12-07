import { describe, expect, it, vi } from 'vitest'

vi.mock('@xyflow/react', () => ({
  ReactFlow: () => null, ReactFlowProvider: ({ children }: { children?: unknown }) => children, Background: () => null, Handle: () => null, Position: { Left: 'left', Right: 'right' },
}))
vi.mock('@xyflow/react/dist/style.css', () => ({}))
import { builderNode, builderStatus, collapseEdge, collapsedMembers, COLLAPSED_SIZE } from '@controller/components/outreach/workflows/canvas/builder-view'
import { resolveOverlaps } from '@controller/components/outreach/workflows/canvas/overlap'
import { cardHeight, groupBox } from '@controller/components/outreach/workflows/graph-utils'
import type { NodeRun } from '@controller/components/outreach/workflows/canvas/RunOverlay'
import type { WorkflowEdge, WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const node = (id: string, type: string, x: number, y: number) => ({ id, type, config: {}, position: { x, y } })
const graph: WorkflowGraph = {
  nodes: [node('t', 'trigger.manual', 0, 0), node('call', 'call.place', 320, 64), node('agent', 'agent.voice', 320, 240), node('end', 'end', 700, 64)],
  edges: [
    { id: 'e1', from: 't', fromPort: 'out', to: 'call' },
    { id: 'e2', from: 'call', fromPort: 'answered', to: 'end' },
    { id: 'e3', from: 'agent', fromPort: 'agent', to: 'call', kind: 'agent' },
  ],
  groups: [{ id: 'b', label: 'AI call', nodes: ['call', 'agent'] }],
}
const group = graph.groups![0]
const run = (status: string, ms: number | null = 10): NodeRun => ({ status, attempts: 1, ms, port: null, error: null })

describe('builderStatus', () => {
  it('is null without a run and idle when none of its steps ran', () => {
    expect(builderStatus(graph, group, null)).toBeNull()
    expect(builderStatus(graph, group, {})).toBe('idle')
  })

  it('judges by the main nodes only: failed, waiting, running, done', () => {
    expect(builderStatus(graph, group, { call: run('error') })).toBe('failed')
    expect(builderStatus(graph, group, { call: run('waiting', null) })).toBe('waiting')
    expect(builderStatus(graph, group, { call: run('ok', null) })).toBe('running')
    expect(builderStatus(graph, group, { call: run('ok') })).toBe('done')
  })

  it('is partial when only some main nodes ran', () => {
    const two = { ...group, nodes: ['call', 'end'] }
    expect(builderStatus(graph, two, { call: run('ok') })).toBe('partial')
  })
})

describe('collapsing', () => {
  it('maps members of collapsed builders only', () => {
    expect([...collapsedMembers(graph, new Set())]).toEqual([])
    expect(Object.fromEntries(collapsedMembers(graph, new Set(['b'])))).toEqual({ call: 'b', agent: 'b' })
  })

  it('moves crossing edges to the box handles, hides inner ones and leaves the rest', () => {
    const hidden = collapsedMembers(graph, new Set(['b']))
    const [e1, e2, e3] = graph.edges as WorkflowEdge[]
    expect(collapseEdge(e1, hidden)).toEqual({ target: 'group:b', targetHandle: 'in' })
    expect(collapseEdge(e2, hidden)).toEqual({ source: 'group:b', sourceHandle: 'out' })
    expect(collapseEdge(e3, hidden)).toBeNull()
    expect(collapseEdge(e1, new Map())).toEqual({})
  })
})

describe('builderNode', () => {
  const opts = { collapsed: new Set<string>(), readOnly: false }

  it('draws the box around its members, header only for the pointer', () => {
    const n = builderNode(graph, group, opts)!
    const b = groupBox(graph, group)!
    expect(n.id).toBe('group:b')
    expect(n.position).toEqual({ x: b.x, y: b.y })
    expect(n.style).toMatchObject({ width: b.width, height: b.height, pointerEvents: 'none' })
    expect(n.dragHandle).toBe('.wf-builder-handle')
    expect(n.draggable).toBe(true)
  })

  it('resizes with its contents', () => {
    const grown = { ...graph, nodes: graph.nodes.map(x => (x.id === 'agent' ? { ...x, position: { x: 320, y: 600 } } : x)) }
    expect((builderNode(grown, group, opts)!.style as { height: number }).height).toBeGreaterThan((builderNode(graph, group, opts)!.style as { height: number }).height)
  })

  it('is one card when collapsed, carrying the summary data', () => {
    const n = builderNode(graph, group, { ...opts, collapsed: new Set(['b']), runs: { call: run('error') }, errors: { b: 2 } })!
    expect(n.style).toEqual(COLLAPSED_SIZE)
    expect(n.dragHandle).toBeUndefined()
    expect(n.data).toMatchObject({ collapsed: true, status: 'failed', errors: 2 })
  })

  it('has no node when its members are gone', () => {
    expect(builderNode(graph, { id: 'x', nodes: ['nope'] }, opts)).toBeNull()
  })

  it('is read only and not draggable on the run page', () => {
    expect(builderNode(graph, group, { ...opts, readOnly: true })!.draggable).toBe(false)
  })
})

describe('resolveOverlaps', () => {
  it('returns the same graph when nothing overlaps', () => {
    expect(resolveOverlaps(graph)).toBe(graph)
  })

  it('moves a loose node that sits on another one', () => {
    const g: WorkflowGraph = { nodes: [node('a', 'delay', 0, 0), node('b', 'delay', 16, 16)], edges: [] }
    const r = resolveOverlaps(g)
    const [a, b] = r.nodes
    expect(a.position).toEqual({ x: 0, y: 0 })
    expect(b.position.y).toBeGreaterThanOrEqual(a.position.y + cardHeight(a))
    expect(b.position.x).toBe(16)
  })

  it('moves a loose node off a builder box and a second box off the first', () => {
    const onBox = { ...graph, nodes: [...graph.nodes, node('x', 'delay', 330, 80)] }
    const r1 = resolveOverlaps(onBox)
    const box = groupBox(r1, group)!
    const x = r1.nodes.find(n => n.id === 'x')!
    expect(x.position.y >= box.y + box.height || x.position.y + cardHeight(x) <= box.y).toBe(true)
    const two: WorkflowGraph = {
      nodes: [node('c1', 'call.place', 0, 0), node('c2', 'call.place', 32, 32)],
      edges: [],
      groups: [{ id: 'g1', nodes: ['c1'] }, { id: 'g2', nodes: ['c2'] }],
    }
    const r2 = resolveOverlaps(two)
    const b1 = groupBox(r2, r2.groups![0])!
    const b2 = groupBox(r2, r2.groups![1])!
    expect(b2.y).toBeGreaterThanOrEqual(b1.y + b1.height)
  })

  it('keeps a builder together when it moves', () => {
    const g: WorkflowGraph = {
      nodes: [node('loose', 'delay', 0, 0), node('call', 'call.place', 0, 0), node('agent', 'agent.voice', 0, 200)],
      edges: [{ id: 'e', from: 'agent', fromPort: 'agent', to: 'call', kind: 'agent' }],
      groups: [{ id: 'b', nodes: ['call', 'agent'] }],
    }
    const r = resolveOverlaps(g)
    const dy = (id: string) => r.nodes.find(n => n.id === id)!.position.y - g.nodes.find(n => n.id === id)!.position.y
    expect(dy('call')).toBe(dy('agent'))
  })
})
