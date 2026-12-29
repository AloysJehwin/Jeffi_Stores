import { describe, it, expect } from 'vitest'
import { getWorkflowTemplate } from '@controller/lib/outreach/workflows/templates'
import { takeOver, templateOf } from '@controller/lib/outreach/workflows/template-update'
import type { WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

const build = (key: string) => getWorkflowTemplate(key)!.build({ showcaseAgentId: 'agent-1' })
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const node = (g: WorkflowGraph, id: string) => g.nodes.find(n => n.id === id)!
const inputsOf = (g: WorkflowGraph) => node(g, 'start').config.inputs as { name: string; label: string; example?: string }[]

// A workflow made from the Showcase template before the cut-off steps came in, then edited by the founder.
function olderCopy(): WorkflowGraph {
  const g = copy(build('showcase-call'))
  const fresh = new Set(['cut_once', 'cut_mark', 'fcut_once', 'fcut_mark', 'cut_wait', 'cut_by', 'back_cut', 'cut_from'])
  g.nodes = g.nodes.filter(n => !fresh.has(n.id))
  g.edges = g.edges.filter(e => !fresh.has(e.from) && !fresh.has(e.to))
  node(g, 'call_result').config.value = '{{= $nodes.call.status }}'
  node(g, 'start').config.inputs = inputsOf(g)
    .filter(i => i.name !== 'reviews')
    .map(i => (i.name === 'phone' ? { ...i, example: '+919876543210' } : i))
    .concat([{ name: 'shop_size', label: 'Shop size' }])
  // The founder's own: a text, a provider, a picked agent, a step name and two steps of theirs.
  node(g, 'send_alert').config.title = 'Preview did not go out'
  node(g, 'call').config.voiceEngine = 'gemini_live'
  node(g, 'agent_call').config.skillId = 'my-agent'
  node(g, 'preview').label = 'Send the preview link'
  const extra: WorkflowNode = { id: 'extra', type: 'team', label: 'Tell the owner', config: { operation: 'notify_staff', message: 'Look' }, position: { x: 0, y: 2400 } }
  const rewired: WorkflowNode = { ...copy(extra), id: 'rewired', label: 'My own alert' }
  g.nodes.push(extra, rewired)
  // An exit the new version wires itself: the new version's wiring wins and this step is left unreached.
  g.edges = g.edges.map(e => (e.from === 'call_result' && e.fromPort === 'failed' ? { ...e, to: 'rewired' } : e))
  return g
}

describe('templateOf', () => {
  it('finds the template a workflow was made from by the steps it shares, not by its name', () => {
    expect(templateOf(build('showcase-call'))).toBe('showcase-call')
    expect(templateOf(olderCopy())).toBe('showcase-call')
    expect(templateOf(build('showcase-callback'))).toBe('showcase-callback')
    expect(templateOf({ nodes: [{ id: 'start', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }], edges: [] })).toBeNull()
  })
})

describe('takeOver', () => {
  it('takes the new steps and logic, and keeps the texts, providers, picks, names, numbers and steps that are the workflow\'s own', () => {
    const next = build('showcase-call')
    const { graph, summary } = takeOver(olderCopy(), next)
    // The new version's steps and wiring.
    for (const n of next.nodes) expect(graph.nodes.some(m => m.id === n.id), n.id).toBe(true)
    expect(node(graph, 'call_result').config.value).toBe(node(next, 'call_result').config.value)
    expect(graph.edges).toContainEqual(expect.objectContaining({ from: 'call_result', fromPort: 'cut_off', to: 'cut_once' }))
    expect(graph.edges).toContainEqual(expect.objectContaining({ from: 'call_result', fromPort: 'failed', to: 'call_alert' }))
    expect(summary.newSteps).toEqual(expect.arrayContaining(['Called back after a cut-off already?', 'Wait 3 min, or take their call-back']))
    expect(summary.changedSteps.find(c => c.step === 'Call result')!.fields).toContain('config.value')
    // What is the workflow's own.
    expect(node(graph, 'send_alert').config.title).toBe('Preview did not go out')
    expect(node(graph, 'call').config.voiceEngine).toBe('gemini_live')
    expect(node(graph, 'agent_call').config.skillId).toBe('my-agent')
    expect(node(graph, 'preview').label).toBe('Send the preview link')
    expect(summary.keptTexts).toEqual([{ step: 'Tell the team', field: 'title' }])
    expect(summary.keptChoices).toEqual([{ step: node(next, 'call').label, field: 'voiceEngine' }, { step: node(next, 'agent_call').label, field: 'skillId' }])
    // Inputs: the new version's, with the workflow's own words, examples and extra inputs.
    const inputs = inputsOf(graph)
    expect(inputs.map(i => i.name)).toEqual([...inputsOf(next).map(i => i.name), 'shop_size'])
    expect(inputs.find(i => i.name === 'phone')!.example).toBe('+919876543210')
    expect(summary.newInputs).toEqual([inputsOf(next).find(i => i.name === 'reviews')!.label])
    expect(summary.ownInputs).toEqual(['Shop size'])
    // Their own steps stay; the ones nothing leads to any more are named.
    expect(summary.ownSteps).toEqual(['Tell the owner', 'My own alert'])
    expect(summary.unreached).toEqual(['Tell the owner', 'My own alert'])
    expect(summary.same).toBe(false)
  })

  it('changes nothing for a workflow that already matches the template', () => {
    const g = build('showcase-call')
    const { graph, summary } = takeOver(copy(g), g)
    expect(summary).toMatchObject({ same: true, newSteps: [], changedSteps: [], keptTexts: [], keptChoices: [], ownSteps: [], newInputs: [] })
    expect(graph.nodes.map(n => n.id)).toEqual(g.nodes.map(n => n.id))
  })

  it('keeps an exit of theirs on a port the new version leaves free', () => {
    const next = build('showcase-call')
    const own = copy(next)
    own.nodes.push({ id: 'mine', type: 'team', label: 'Mine', config: { operation: 'notify_staff' }, position: { x: 0, y: 0 } })
    own.edges.push({ id: 'e_mine', from: 'won', fromPort: 'out', to: 'mine' }, { id: 'e_mine2', from: 'mine', fromPort: 'out', to: 'won' })
    const { graph, summary } = takeOver(own, next)
    expect(graph.edges).toContainEqual(expect.objectContaining({ id: 'e_mine2' }))
    expect(summary.ownSteps).toEqual(['Mine'])
  })
})
