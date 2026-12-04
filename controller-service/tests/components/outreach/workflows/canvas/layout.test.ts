import { describe, expect, it } from 'vitest'
import { COL_GAP, NODE_WIDTH, ROW_GAP, nodeHeight, tidyLayout } from '@controller/components/outreach/workflows/canvas/layout'

const n = (id: string, height = nodeHeight(1)) => ({ id, height })

describe('tidyLayout', () => {
  it('puts a chain in columns left to right on one row', () => {
    const p = tidyLayout([n('a'), n('b'), n('c')], [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }])
    expect(p.a.x).toBe(0)
    expect(p.b.x).toBe(NODE_WIDTH + COL_GAP)
    expect(p.c.x).toBe(2 * (NODE_WIDTH + COL_GAP))
    expect(new Set([p.a.y, p.b.y, p.c.y]).size).toBe(1)
  })

  it('layers by the longest path, so a node after a diamond sits after both branches', () => {
    const p = tidyLayout([n('t'), n('x'), n('y'), n('j')], [{ from: 't', to: 'x' }, { from: 't', to: 'y' }, { from: 'x', to: 'j' }, { from: 'y', to: 'j' }, { from: 't', to: 'j' }])
    expect(p.j.x).toBe(2 * (NODE_WIDTH + COL_GAP))
    expect(p.x.x).toBe(p.y.x)
  })

  it('never overlaps nodes in a column', () => {
    const p = tidyLayout([n('t'), n('a', 100), n('b', 100), n('c', 100)], [{ from: 't', to: 'a' }, { from: 't', to: 'b' }, { from: 't', to: 'c' }])
    const ys = ['a', 'b', 'c'].map(id => p[id].y).sort((x, y) => x - y)
    expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(100 + ROW_GAP)
    expect(ys[2] - ys[1]).toBeGreaterThanOrEqual(100 + ROW_GAP)
  })

  it('survives a loop and edges to nodes that are not there', () => {
    const p = tidyLayout([n('a'), n('b')], [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'a', to: 'ghost' }])
    expect(p.a.x).toBeLessThan(p.b.x)
  })

  it('starts at the origin and keeps unconnected nodes apart', () => {
    const p = tidyLayout([n('a'), n('b')], [], { x: 160, y: 320 })
    expect(p.a.x).toBe(160)
    expect(Math.min(p.a.y, p.b.y)).toBe(320)
    expect(p.a.y).not.toBe(p.b.y)
  })
})
