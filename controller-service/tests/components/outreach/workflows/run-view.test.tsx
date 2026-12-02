import { describe, expect, it, vi } from 'vitest'

vi.mock('@xyflow/react', () => ({
  ReactFlow: () => null, ReactFlowProvider: ({ children }: { children?: unknown }) => children, Background: () => null, Handle: () => null, Position: { Left: 'left', Right: 'right' },
}))
vi.mock('@xyflow/react/dist/style.css', () => ({}))

import { runHighlights } from '@controller/components/outreach/workflows/RunsPanel'

describe('runHighlights', () => {
  const graph = {
    nodes: ['t', 'a', 'b', 'c'].map(id => ({ id, type: 'end', config: {}, position: { x: 0, y: 0 } })),
    edges: [
      { id: 'e1', from: 't', fromPort: 'out', to: 'a' },
      { id: 'e2', from: 'a', fromPort: 'ok', to: 'b' },
      { id: 'e3', from: 'a', fromPort: 'error', to: 'c' },
    ],
  }
  it('marks the visited nodes, the failed ones and only the edges the run took', () => {
    const h = runHighlights(graph, [
      { node_id: 't', port: 'out', status: 'ok' },
      { node_id: 'a', port: 'ok', status: 'ok' },
      { node_id: 'b', port: null, status: 'error' },
    ], null)
    expect([...h.visited].sort()).toEqual(['a', 'b', 't'])
    expect([...h.failed]).toEqual(['b'])
    expect([...h.taken].sort()).toEqual(['e1', 'e2'])
  })
})
