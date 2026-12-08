// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn() }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({ TOOL_NAMES: [] }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ istDayStart: () => new Date('2026-12-01T18:30:00Z') }))

import { resolveOverlaps } from '@controller/components/outreach/workflows/canvas/overlap'
import { applyOps } from '@controller/lib/outreach/workflows/assistant-ops'
import {
  BUILDERS, cleanExposed, copyGroup, groupCallParts, instantiateBuilder, looseCalls, MAX_EXPOSED, patchGroup, removeFromGroups, SHOWCASE_OUTCOMES, SHOWCASE_TOOLS,
} from '@controller/lib/outreach/workflows/builders'
import { cleanGraph } from '@controller/lib/outreach/workflows/store'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const AGENT = '00000000-0000-4000-8000-000000000001'
const EMPTY: WorkflowGraph = { nodes: [], edges: [] }
const node = (id: string, type: string) => ({ id, type, config: {}, position: { x: 0, y: 0 } })
const nodes = [node('call', 'call.place'), node('agent', 'agent.voice'), node('tts', 'voice.tts')]
const types = (graph: WorkflowGraph) => new Map(graph.nodes.map(n => [n.id, n.type]))

describe('stored builder fields', () => {
  it('keeps description, colour, preset and settings, bounded', () => {
    const exposed = [{ node: 'call', field: 'to', label: ' Number ' }, { node: 'agent', field: 'greeting' }]
    const [g] = cleanGraph({ nodes, edges: [], groups: [{ id: 'b', label: ' Call ', description: 'd'.repeat(400), color: 'blue', preset: 'builder.call', exposed, nodes: ['call', 'agent'] }] }).groups!
    expect(g).toEqual({ id: 'b', label: 'Call', description: 'd'.repeat(300), color: 'blue', preset: 'builder.call', exposed: [{ node: 'call', field: 'to', label: 'Number' }, { node: 'agent', field: 'greeting' }], nodes: ['call', 'agent'] })
  })

  it('drops unknown values, and settings that point at no member or no field of it', () => {
    const exposed = [{ node: 'tts', field: 'voice' }, { node: 'call', field: 'voice' }, { node: 'gone', field: 'to' }, { node: 'call', field: 'to' }, { node: 'call', field: 'to' }, null]
    const [g] = cleanGraph({ nodes, edges: [], groups: [{ id: 'b', color: 'pink', preset: 'builder.nope', description: 7, exposed, nodes: ['call'] }] }).groups!
    expect(g).toEqual({ id: 'b', exposed: [{ node: 'call', field: 'to' }], nodes: ['call'] })
  })

  it('keeps twelve settings at most', () => {
    const fields = ['skillId', 'instruction', 'greeting', 'language', 'context', 'inputs', 'model', 'effort', 'maxTokens', 'memory', 'memoryKey', 'maxToolCallsPerTurn']
    const many = [...fields.map(field => ({ node: 'agent', field })), { node: 'tts', field: 'voice' }]
    expect(cleanExposed(many, new Map([['agent', 'agent.voice'], ['tts', 'voice.tts']]))).toHaveLength(MAX_EXPOSED)
  })
})

describe('editing a builder', () => {
  const graph: WorkflowGraph = {
    nodes,
    edges: [],
    groups: [{ id: 'b', label: 'Call', nodes: ['call', 'agent'], exposed: [{ node: 'call', field: 'to' }, { node: 'agent', field: 'greeting' }] }],
  }

  it('sets fields as typed and drops emptied ones', () => {
    expect(patchGroup(graph, 'b', { label: 'Offer ', description: 'The call', color: 'rose' }).groups![0]).toMatchObject({ label: 'Offer ', description: 'The call', color: 'rose' })
    expect(patchGroup(graph, 'b', { label: '', exposed: [] }).groups![0]).toEqual({ id: 'b', nodes: ['call', 'agent'] })
  })

  it('drops a setting with the node that leaves', () => {
    expect(removeFromGroups(graph, ['call']).groups![0].exposed).toEqual([{ node: 'agent', field: 'greeting' }])
  })

  it('points a pasted copy’s settings at the copied nodes', () => {
    const ids = new Map([['call', 'call_2'], ['agent', 'agent_2']])
    expect(copyGroup(graph.groups![0], 'builder_2', ids, [node('call_2', 'call.place'), node('agent_2', 'agent.voice')])).toEqual({
      id: 'builder_2', label: 'Call', exposed: [{ node: 'call_2', field: 'to' }, { node: 'agent_2', field: 'greeting' }], nodes: ['call_2', 'agent_2'],
    })
    expect(copyGroup(graph.groups![0], 'builder_3', new Map(), [])).toBeNull()
  })

  it('takes a description from Ask AI', () => {
    const out = applyOps({ nodes, edges: [] }, [{ op: 'group', nodes: ['call', 'tts'], label: 'Voice', description: 'How it sounds' }])
    expect(out.rejected).toEqual([])
    expect(out.graph.groups![0]).toMatchObject({ label: 'Voice', description: 'How it sounds', nodes: ['call', 'tts'] })
  })
})

describe('builder recipes', () => {
  it.each(Object.keys(BUILDERS))('%s names only real parameters of its own nodes as settings', kind => {
    const made = instantiateBuilder(kind, EMPTY, { x: 0, y: 0 })!
    expect(made.group.preset).toBe(kind)
    expect(made.group.exposed!.length).toBeGreaterThan(0)
    expect(made.group.exposed!.length).toBeLessThanOrEqual(MAX_EXPOSED)
    expect(cleanExposed(made.group.exposed, types({ nodes: made.nodes, edges: [] }))).toEqual(made.group.exposed)
  })
})

describe('builder.showcase_agent', () => {
  const made = instantiateBuilder('builder.showcase_agent', EMPTY, { x: 0, y: 0 }, { agents: { 'showcase-offer': AGENT } })!
  const trigger = { id: 'start', type: 'trigger.manual', config: { inputs: [{ name: 'phone', label: 'Phone', type: 'phone' }] }, position: { x: -480, y: 0 } }
  const graph: WorkflowGraph = { nodes: [trigger, ...made.nodes], edges: [{ id: 'e', from: 'start', fromPort: 'out', to: 'call' }, ...made.edges], groups: [made.group] }

  it('is a valid workflow behind a trigger: a call with outcome exits and the Showcase agent', () => {
    expect(validateGraph(graph).errors).toEqual([])
    const config = (id: string) => made.nodes.find(n => n.id === id)!.config
    expect(config('call')).toMatchObject({ exits: 'outcomes', outcomes: SHOWCASE_OUTCOMES })
    expect(config('agent').skillId).toBe(AGENT)
    expect(instantiateBuilder('builder.showcase_agent', EMPTY, { x: 0, y: 0 })!.nodes.find(n => n.id === 'agent')!.config.skillId).toBe('')
  })

  it('attaches the speech engines and the agent to the call, and every tool to the agent', () => {
    const parent = (id: string) => made.edges.find(e => e.from === id)?.to
    for (const id of ['stt', 'agent', 'tts']) expect(parent(id)).toBe('call')
    expect(made.nodes.filter(n => n.type.startsWith('tool.')).map(n => n.type)).toEqual(SHOWCASE_TOOLS.map(t => `tool.${t}`))
    for (const name of SHOWCASE_TOOLS) expect(parent(name)).toBe('agent')
    expect(made.group.nodes).toEqual(made.nodes.map(n => n.id))
  })

  it('lays its cards out without overlaps', () => {
    const own = { nodes: made.nodes, edges: made.edges, groups: [made.group] }
    expect(resolveOverlaps(own)).toBe(own)
  })

  it('brings up the number, the greeting, instruction and language, and the voice', () => {
    expect(made.group).toMatchObject({ label: 'Showcase agent', preset: 'builder.showcase_agent' })
    expect(made.group.exposed).toEqual([
      { node: 'call', field: 'to' },
      { node: 'agent', field: 'greeting' },
      { node: 'agent', field: 'instruction' },
      { node: 'agent', field: 'language' },
      { node: 'tts', field: 'voice' },
    ])
    expect(cleanGraph(graph).groups).toEqual([made.group])
  })
})

describe('grouping the calls of an existing graph', () => {
  const sub = (from: string, to: string, kind: 'agent' | 'stt' | 'tts' | 'tool') => ({ id: `e_${from}_${to}`, from, fromPort: kind, to, kind })
  const graph: WorkflowGraph = {
    nodes: [
      { ...node('offer', 'call.place'), label: 'Offer call' },
      { ...node('a1', 'agent.voice'), config: { skillId: AGENT } },
      node('tts', 'voice.tts'), node('tool', 'tool.startPreview'),
      node('plain', 'call.place'), node('a2', 'agent.voice'),
      node('answer', 'call.answer'), node('a3', 'agent.voice'),
      node('bare', 'call.place'),
    ],
    edges: [sub('a1', 'offer', 'agent'), sub('tts', 'offer', 'tts'), sub('tool', 'a1', 'tool'), sub('a2', 'plain', 'agent'), sub('a3', 'answer', 'agent')],
  }
  const made = groupCallParts(graph, { agents: { 'showcase-offer': AGENT }, nameOf: n => n.label ?? `Call ${n.id}` })
  const [offer, plain, answer] = made.graph.groups!

  it('frames each call with all its parts, leaving a call with nothing attached alone', () => {
    expect(looseCalls(graph).map(c => c.call.id)).toEqual(['offer', 'plain', 'answer'])
    expect(made.groupIds).toEqual(made.graph.groups!.map(g => g.id))
    expect(offer).toMatchObject({ label: 'Offer call', preset: 'builder.showcase_agent', nodes: ['offer', 'a1', 'tts', 'tool'] })
    expect(plain).toMatchObject({ label: 'Call plain', preset: 'builder.call', nodes: ['plain', 'a2'] })
    expect(made.graph.nodes).toBe(graph.nodes)
    expect(made.graph.edges).toBe(graph.edges)
  })

  it('brings up the recipe settings its nodes have', () => {
    expect(offer.exposed).toEqual([
      { node: 'offer', field: 'to' },
      { node: 'a1', field: 'greeting' },
      { node: 'a1', field: 'instruction' },
      { node: 'a1', field: 'language' },
      { node: 'tts', field: 'voice' },
    ])
    expect(answer.preset).toBe('builder.answer')
    expect(answer.exposed!.map(e => e.node)).toEqual(['a3', 'a3', 'a3', 'a3'])
  })

  it('offers nothing once they are grouped', () => {
    expect(looseCalls(made.graph)).toEqual([])
    expect(groupCallParts(made.graph).graph).toBe(made.graph)
  })
})
