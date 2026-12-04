import { describe, expect, it, vi } from 'vitest'

vi.mock('@xyflow/react', () => ({
  ReactFlow: () => null, ReactFlowProvider: ({ children }: { children?: unknown }) => children, Background: () => null, Handle: () => null, Position: { Left: 'left', Right: 'right' },
}))
vi.mock('@xyflow/react/dist/style.css', () => ({}))
import { changedNodeIds, downstreamOf, fragmentOf, fragmentText, FRAGMENT_FORMAT, insertOnEdge, parseFragment, pasteFragment, removeNode } from '@controller/components/outreach/workflows/graph-utils'
import { isTextTarget, matchShortcut } from '@controller/components/outreach/workflows/canvas/shortcuts'
import { edgeCountsFrom, nodeRunsFrom, pinsFromSteps } from '@controller/components/outreach/workflows/canvas/RunOverlay'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const node = (id: string, type = 'delay', config: Record<string, unknown> = { minutes: 5 }, x = 0, y = 0) => ({ id, type, config, position: { x, y } })
const edge = (from: string, to: string, fromPort = 'out') => ({ id: `e_${from}_${fromPort}_${to}`, from, fromPort, to })
const g: WorkflowGraph = {
  nodes: [node('trigger_manual', 'trigger.manual', {}), node('delay', 'delay', { minutes: 5 }, 300, 0), node('delay_2', 'delay', { minutes: 9 }, 600, 0)],
  edges: [edge('trigger_manual', 'delay'), edge('delay', 'delay_2')],
  notes: [{ id: 'note_1', text: 'hi', position: { x: 0, y: 200 } }],
}

describe('paste', () => {
  it('renames node ids, rewires only edges inside the fragment and keeps the original untouched', () => {
    const frag = fragmentOf(g, ['delay', 'delay_2'])
    expect(frag.edges).toHaveLength(1)
    const r = pasteFragment(g, frag, { x: 32, y: 32 })
    expect(r.nodeIds).toEqual(['delay_3', 'delay_4'])
    expect(r.graph.nodes).toHaveLength(5)
    const added = r.graph.edges.find(e => e.from === 'delay_3')!
    expect(added.to).toBe('delay_4')
    expect(r.graph.edges.every(e => r.graph.nodes.some(n => n.id === e.from) && r.graph.nodes.some(n => n.id === e.to))).toBe(true)
    expect(r.graph.nodes.find(n => n.id === 'delay_3')!.position).toEqual({ x: 336, y: 32 })
    expect(g.nodes).toHaveLength(3)
  })

  it('pasting twice never reuses an id, notes included', () => {
    const frag = fragmentOf(g, ['delay'], ['note_1'])
    const once = pasteFragment(g, frag)
    const twice = pasteFragment(once.graph, frag)
    const ids = twice.graph.nodes.map(n => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    const noteIds = twice.graph.notes!.map(n => n.id)
    expect(noteIds).toEqual(['note_1', 'note_2', 'note_3'])
  })

  it('leaves a second trigger out and drops edges that lose an end', () => {
    const frag = fragmentOf(g, ['trigger_manual', 'delay'])
    const r = pasteFragment(g, frag)
    expect(r.nodeIds).toEqual(['delay_3'])
    expect(r.graph.edges).toHaveLength(2)
  })

  it('round-trips through clipboard text, from another tab or workflow', () => {
    const text = fragmentText(fragmentOf(g, ['delay', 'delay_2']))
    expect(JSON.parse(text).format).toBe(FRAGMENT_FORMAT)
    const f = parseFragment(text)!
    expect(f.nodes.map(n => n.id)).toEqual(['delay', 'delay_2'])
    const into = pasteFragment({ nodes: [], edges: [] }, f)
    expect(into.nodeIds).toEqual(['delay', 'delay_2'])
  })

  it('reads a bare { nodes, edges } and refuses other text', () => {
    expect(parseFragment(JSON.stringify({ nodes: [node('a')], edges: [] }))!.nodes).toHaveLength(1)
    expect(parseFragment('hello')).toBeNull()
    expect(parseFragment(JSON.stringify({ format: 'something-else', nodes: [node('a')] }))).toBeNull()
    expect(parseFragment(JSON.stringify({ nodes: [{ id: 1 }] }))).toBeNull()
    expect(parseFragment(JSON.stringify({ nodes: [], edges: [] }))).toBeNull()
  })
})

describe('insert on an edge', () => {
  it('splices the node between the ends, midway', () => {
    const r = insertOnEdge(g, 'e_delay_out_delay_2', node('wait_reply', 'wait.reply', {}))
    expect(r.edges.find(e => e.id === 'e_delay_out_delay_2')).toBeUndefined()
    expect(r.edges.some(e => e.from === 'delay' && e.to === 'wait_reply')).toBe(true)
    expect(r.edges.some(e => e.from === 'wait_reply' && e.to === 'delay_2')).toBe(true)
    expect(r.nodes.find(n => n.id === 'wait_reply')!.position).toEqual({ x: 448, y: 0 })
  })

  it('does nothing for an edge that is not there', () => {
    expect(insertOnEdge(g, 'nope', node('x'))).toBe(g)
  })
})

describe('stale tracking', () => {
  it('marks a changed node and everything after it, not moves or pins', () => {
    const edited = { ...g, nodes: g.nodes.map(n => (n.id === 'delay' ? { ...n, config: { minutes: 6 } } : n)) }
    expect([...changedNodeIds(g, edited)].sort()).toEqual(['delay', 'delay_2'])
    const moved = { ...g, nodes: g.nodes.map(n => (n.id === 'delay' ? { ...n, position: { x: 1, y: 1 } } : n)) }
    expect(changedNodeIds(g, moved).size).toBe(0)
    const pinned = { ...g, nodes: g.nodes.map(n => (n.id === 'delay' ? { ...n, pinned: { port: 'out', output: { a: 1 } } } : n)) }
    expect(changedNodeIds(g, pinned).size).toBe(0)
  })

  it('counts a new or rewired node as changed', () => {
    const added = { ...g, nodes: [...g.nodes, node('delay_3')] }
    expect([...changedNodeIds(g, added)]).toEqual(['delay_3'])
    const rewired = { ...g, edges: [edge('trigger_manual', 'delay_2'), edge('delay', 'delay_2')] }
    expect(changedNodeIds(g, rewired).has('delay_2')).toBe(true)
  })

  it('downstream follows edges and stops at loops', () => {
    const loop = { edges: [edge('a', 'b'), edge('b', 'a'), edge('b', 'c')] }
    expect([...downstreamOf(loop, ['a'])].sort()).toEqual(['a', 'b', 'c'])
  })
})

describe('notes survive graph edits', () => {
  it('removeNode keeps notes', () => {
    expect(removeNode(g, 'delay').notes).toEqual(g.notes)
  })
})

describe('shortcuts', () => {
  it('maps keys to actions, with or without Cmd', () => {
    expect(matchShortcut({ key: 'z', ctrlKey: true })).toBe('undo')
    expect(matchShortcut({ key: 'z', metaKey: true, shiftKey: true })).toBe('redo')
    expect(matchShortcut({ key: 'd', ctrlKey: true })).toBe('duplicate')
    expect(matchShortcut({ key: 'd' })).toBe('disable')
    expect(matchShortcut({ key: '1' })).toBe('fit')
    expect(matchShortcut({ key: 'T', altKey: true, shiftKey: true })).toBe('tidy')
    expect(matchShortcut({ key: '/' })).toBe('search')
    expect(matchShortcut({ key: 'x' })).toBeNull()
    expect(matchShortcut({ key: 'd', shiftKey: true })).toBeNull()
  })

  it('knows a text field from a button', () => {
    expect(isTextTarget(document.createElement('textarea'))).toBe(true)
    const text = document.createElement('input')
    expect(isTextTarget(text)).toBe(true)
    const box = document.createElement('input')
    box.type = 'checkbox'
    expect(isTextTarget(box)).toBe(false)
    expect(isTextTarget(document.createElement('button'))).toBe(false)
    expect(isTextTarget(null)).toBe(false)
  })
})

describe('run overlay data', () => {
  const step = (node_id: string, port: string | null, status = 'ok', attempt = 1, output: Record<string, unknown> | null = { v: node_id }, ms = 1500) => ({
    node_id, port, status, attempt, output, error: status === 'error' ? 'boom' : null,
    started_at: '2026-12-04T10:00:00.000Z', finished_at: new Date(Date.parse('2026-12-04T10:00:00.000Z') + ms).toISOString(),
  }) as never

  it('sums attempts and time per node and takes the last status', () => {
    const r = nodeRunsFrom([step('delay', 'out', 'error', 1), step('delay', 'out', 'ok', 2), step('delay_2', null, 'waiting', 1, null)])
    expect(r.delay).toMatchObject({ status: 'ok', attempts: 2, ms: 3000 })
    expect(r.delay_2.status).toBe('waiting')
  })

  it('counts, per edge, the runs that took it', () => {
    const a = [step('trigger_manual', 'out'), step('delay', 'out'), step('delay_2', 'out')]
    const b = [step('trigger_manual', 'out'), step('delay', 'out')]
    const counts = edgeCountsFrom(g, [a, b])
    expect(counts['e_trigger_manual_out_delay']).toBe(2)
    expect(counts['e_delay_out_delay_2']).toBe(1)
  })

  it('pins each node\'s last good output, skipping failures and oversized outputs', () => {
    const huge = { text: 'x'.repeat(40_000) }
    const r = pinsFromSteps(g, [step('trigger_manual', 'out'), step('delay', 'out', 'error', 1, null), step('delay_2', 'out', 'ok', 1, huge)], 'run1', '2026-12-04T10:00:00Z')
    expect(r.pinned).toEqual(['trigger_manual'])
    expect(r.skipped).toBe(1)
    expect(r.graph.nodes.find(n => n.id === 'trigger_manual')!.pinned).toEqual({ port: 'out', output: { v: 'trigger_manual' }, runId: 'run1', pinnedAt: '2026-12-04T10:00:00Z' })
    expect(r.graph.nodes.find(n => n.id === 'delay')!.pinned).toBeUndefined()
    expect(pinsFromSteps(g, [], 'run1').graph).toBe(g)
  })
})
