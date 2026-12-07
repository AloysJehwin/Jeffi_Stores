import { describe, it, expect } from 'vitest'
import { BUILDERS, expandBuilders, instantiateBuilder } from '@controller/lib/outreach/workflows/builders'
import { NODE_MANIFEST } from '@controller/lib/outreach/workflows/node-manifest'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const STEPS = ['showcase.facts', 'showcase.copy', 'showcase.pictures', 'showcase.compose', 'showcase.qa']

describe('builder.showcase', () => {
  const empty: WorkflowGraph = { nodes: [], edges: [] }
  const made = instantiateBuilder('builder.showcase', empty, { x: 100, y: 50 })!

  it('lays the five steps in a row and wires each one to the next by its ok exit', () => {
    expect(made.nodes.map(n => n.type)).toEqual(STEPS)
    expect(made.nodes.map(n => n.position.x)).toEqual([100, 420, 740, 1060, 1380])
    expect(new Set(made.nodes.map(n => n.position.y))).toEqual(new Set([50]))
    expect(made.edges).toHaveLength(4)
    made.edges.forEach((e, i) => expect(e).toMatchObject({ from: made.nodes[i].id, fromPort: 'ok', to: made.nodes[i + 1].id }))
    expect(made.edges.every(e => e.kind === undefined)).toBe(true)
  })

  it('is one group holding every step, and the engine sees only the plain nodes', () => {
    expect(made.group).toMatchObject({ label: 'Showcase site', nodes: made.nodes.map(n => n.id) })
    const graph = { nodes: made.nodes, edges: made.edges, groups: [made.group] }
    expect(expandBuilders(graph)).toEqual({ nodes: made.nodes, edges: made.edges })
  })

  it('every step is a manifest node with ok and failed exits', () => {
    for (const t of STEPS) expect(NODE_MANIFEST[t].ports).toEqual(['ok', 'failed'])
    expect(BUILDERS['builder.showcase'].parts.map(p => p.type)).toEqual(STEPS)
  })

  it('takes free ids when another builder is already on the canvas', () => {
    const again = instantiateBuilder('builder.showcase', { nodes: made.nodes, edges: made.edges, groups: [made.group] }, { x: 0, y: 400 })!
    expect(again.nodes.map(n => n.id)).toEqual(['facts_2', 'copy_2', 'pictures_2', 'compose_2', 'qa_2'])
    expect(again.group.id).toBe('builder_2')
  })
})
