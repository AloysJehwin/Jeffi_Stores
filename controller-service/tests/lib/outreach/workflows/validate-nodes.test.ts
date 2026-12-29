import { describe, it, expect } from 'vitest'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import { nodePorts, NODE_CATEGORIES, NODE_MANIFEST } from '@controller/lib/outreach/workflows/node-manifest'
import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

const n = (id: string, type: string, config: Record<string, unknown> = {}): WorkflowNode => ({ id, type, config, position: { x: 0, y: 0 } })
const e = (from: string, fromPort: string, to: string): WorkflowEdge => ({ id: `${from}.${fromPort}.${to}`, from, fromPort, to })
const g = (nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowGraph => ({ nodes, edges })

/** trigger -> node under test -> end on the given exit. */
const one = (type: string, config: Record<string, unknown>, port = 'ok') => validateGraph(g([n('t', 'trigger.manual'), n('x', type, config), n('end', 'end', {})], [e('t', 'out', 'x'), e('x', port, 'end')]))
const errorsOf = (v: ReturnType<typeof validateGraph>, field: string) => v.errors.filter(x => x.field === field).map(x => x.message)

describe('the manifest of the newer nodes', () => {
  const NEW = ['agent.router', 'agent.team', 'flow.subworkflow', 'flow.split', 'flow.wait_until', 'flow.stop', 'data.lookup', 'data.transform', 'data.date', 'list.add', 'contact.tag', 'contact.note', 'ai.extract', 'ai.summarize', 'ai.translate', 'ai.sentiment', 'ai.generate', 'whatsapp.media', 'whatsapp.buttons', 'email.send', 'notify.staff', 'human.approval', 'store.order']

  it('has all of them, each with help on its fields where a value needs explaining', () => {
    for (const t of NEW) expect(NODE_MANIFEST[t], t).toBeTruthy()
    expect(NODE_MANIFEST['store.coupon']).toBeUndefined()
    for (const c of ['flow', 'data', 'people', 'store']) expect(NODE_CATEGORIES).toContain(c)
  })

  it('marks the ones that wait, and the ones that touch the phone', () => {
    for (const t of ['agent.team', 'flow.subworkflow', 'flow.wait_until', 'whatsapp.buttons', 'human.approval']) expect(NODE_MANIFEST[t].waits, t).toBe(true)
    for (const t of ['agent.team', 'whatsapp.media', 'whatsapp.buttons']) expect(NODE_MANIFEST[t].channel, t).toBe(true)
    for (const t of ['email.send', 'notify.staff', 'human.approval', 'ai.generate', 'flow.split']) expect(NODE_MANIFEST[t].channel, t).toBeFalsy()
  })

  it('derives the router’s and the buttons’ exits from their config', () => {
    expect(nodePorts({ type: 'agent.router', config: { agents: ['customer-support', ' sales ', 'sales', ''] } })).toEqual(['customer-support', 'sales', 'none'])
    expect(nodePorts({ type: 'agent.router', config: {} })).toEqual(['none'])
    expect(nodePorts({ type: 'whatsapp.buttons', config: { buttons: ['Yes', 'No'] } })).toEqual(['Yes', 'No', 'timeout'])
    expect(nodePorts({ type: 'agent.team', config: {} })).toEqual(['done', 'partial', 'failed'])
    expect(nodePorts({ type: 'human.approval', config: {} })).toEqual(['approved', 'rejected', 'timeout'])
    expect(nodePorts({ type: 'ai.sentiment', config: {} })).toEqual(['positive', 'neutral', 'negative'])
    expect(nodePorts({ type: 'flow.stop', config: {} })).toEqual([])
  })
})

describe('agents', () => {
  it('the router needs agents, at most 8, none twice; one agent is only a warning', () => {
    expect(errorsOf(one('agent.router', { text: 'x', agents: [] }, 'none'), 'agents')).toEqual(['Agents to choose from is required'])
    expect(errorsOf(one('agent.router', { text: 'x', agents: Array.from({ length: 9 }, (_, i) => `a${i}`) }, 'none'), 'agents')).toEqual(['A supervisor picks from up to 8 agents'])
    expect(errorsOf(one('agent.router', { text: 'x', agents: ['a', 'b', 'a'] }, 'none'), 'agents')).toEqual(['"a" is listed twice'])
    const solo = one('agent.router', { text: 'x', agents: ['a'] }, 'a')
    expect(solo.ok).toBe(true)
    expect(solo.warnings.some(w => w.field === 'agents')).toBe(true)
    expect(errorsOf(one('agent.router', { text: 'x', agents: 'not a list' }, 'none'), 'agents')).toEqual(['Agents to choose from must be a list of agents'])
  })

  it('an exit exists only for a chosen agent', () => {
    const v = validateGraph(g([n('t', 'trigger.manual'), n('r', 'agent.router', { text: 'x', agents: ['a', 'b'] }), n('end', 'end', {})], [e('t', 'out', 'r'), e('r', 'a', 'end'), e('r', 'c', 'end')]))
    expect(v.errors.map(x => x.message)).toContain('Route to agent has no exit called "c"')
  })

  it('a team has up to 5 agents, a team of one is a warning', () => {
    expect(errorsOf(one('agent.team', { agents: ['a', 'b', 'c', 'd', 'e', 'f'] }, 'done'), 'agents')).toEqual(['A team has up to 5 agents'])
    expect(one('agent.team', { agents: ['a'] }, 'done').warnings.some(w => w.message.startsWith('A team of one'))).toBe(true)
    expect(one('agent.team', { agents: ['a', 'b'] }, 'done').ok).toBe(true)
  })
})

describe('messages', () => {
  it('ask on WhatsApp: option limits per kind, a template for a closed chat, a reminder before the deadline', () => {
    const ask = (config: Record<string, unknown>) => one('whatsapp.ask', { question: 'Open on Sundays?', ...config }, 'answered')
    expect(errorsOf(ask({ answerType: 'buttons', options: ['a', 'b', 'c', 'd'] }), 'options')).toContain('WhatsApp allows up to 3 buttons')
    expect(errorsOf(ask({ answerType: 'list', options: ['x'.repeat(25)] }), 'options')).toContain('A list row is at most 24 characters')
    expect(errorsOf(ask({ answerType: 'buttons', options: [] }), 'options')).toEqual(['Options is required'])
    expect(errorsOf(ask({ answerType: 'free' }), 'options')).toEqual([])
    expect(errorsOf(ask({ template: 'details_needed', remindAfterMinutes: 90, timeoutMinutes: 60 }), 'remindAfterMinutes')).toEqual(['The reminder has to come before the wait ends'])
    expect(errorsOf(ask({ templateAsks: true }), 'template')).toEqual(['"The template asks the question" needs a template'])
    const bare = ask({})
    expect(bare.ok).toBe(true)
    expect(bare.warnings.map(w => w.message).join(' ')).toContain('Pick an approved template')
    expect(ask({ template: 'details_needed' }).warnings.filter(w => w.field === 'template')).toEqual([])
  })

  it('buttons: 1 to 3, 20 characters, distinct, a question of at most 1024', () => {
    expect(errorsOf(one('whatsapp.buttons', { body: 'Q', buttons: ['a', 'b', 'c', 'd'] }, 'a'), 'buttons')).toContain('WhatsApp allows up to 3 buttons')
    expect(errorsOf(one('whatsapp.buttons', { body: 'Q', buttons: ['x'.repeat(21)] }, 'timeout'), 'buttons')).toContain('A button label is at most 20 characters')
    expect(errorsOf(one('whatsapp.buttons', { body: 'Q', buttons: ['Yes', 'yes'] }, 'Yes'), 'buttons')).toContain('"yes" is listed twice')
    expect(errorsOf(one('whatsapp.buttons', { body: 'Q'.repeat(1025), buttons: ['Yes'] }, 'Yes'), 'body')).toEqual(['The question is at most 1024 characters'])
    expect(errorsOf(one('whatsapp.buttons', { body: 'Q', buttons: [] }, 'timeout'), 'buttons')).toEqual(['Buttons is required'])
    expect(one('whatsapp.buttons', { body: 'Q', buttons: ['Yes', 'No'], timeoutMinutes: 60 }, 'Yes').ok).toBe(true)
  })

  it('media and email: https links and real addresses, templates allowed', () => {
    expect(errorsOf(one('whatsapp.media', { url: 'http://x.example.com/a.png' }), 'url')).toEqual(['Only https links are allowed'])
    expect(one('whatsapp.media', { url: 'https://x.example.com/a.png' }).ok).toBe(true)
    expect(one('whatsapp.media', { url: '{{vars.link}}' }).ok).toBe(true)
    expect(errorsOf(one('email.send', { to: 'nope', subject: 's', body: 'b' }), 'to')).toEqual(['That is not an email address'])
    expect(one('email.send', { to: '{{contact.email}}', subject: 's', body: 'b' }).ok).toBe(true)
    expect(one('email.send', { to: 'a@b.co', subject: 's', body: 'b' }).ok).toBe(true)
  })
})

describe('flow, people and data', () => {
  it('split: a percent from 0 to 100', () => {
    expect(errorsOf(one('flow.split', { percent: 150 }, 'a'), 'percent')).toEqual(['Percent must be between 0 and 100'])
    expect(errorsOf(one('flow.split', { percent: 'half' }, 'a'), 'percent')).toContain('Percent must be between 0 and 100')
    expect(one('flow.split', { percent: 0 }, 'a').ok).toBe(true)
  })

  it('wait until: a 24-hour time, or a date when that mode is chosen', () => {
    expect(errorsOf(one('flow.wait_until', { mode: 'time_of_day', time: '25:61' }, 'out'), 'time')).toEqual(['Time of day must look like 09:30'])
    expect(one('flow.wait_until', { mode: 'time_of_day', time: '9:30' }, 'out').ok).toBe(true)
    expect(one('flow.wait_until', {}, 'out').ok).toBe(true)
    expect(errorsOf(one('flow.wait_until', { mode: 'date' }, 'out'), 'date')).toEqual(['Date and time is required'])
    expect(one('flow.wait_until', { mode: 'date', date: '2026-12-25T10:00' }, 'out').ok).toBe(true)
  })

  it('a stop node has no exits', () => {
    const v = validateGraph(g([n('t', 'trigger.manual'), n('s', 'flow.stop', { reason: 'no' }), n('end', 'end', {})], [e('t', 'out', 's'), e('s', 'out', 'end')]))
    expect(v.errors.map(x => x.message)).toContain('Stop and Error ends the run and has no exits')
  })

  it('approval: 1 to 5 approvals', () => {
    expect(errorsOf(one('human.approval', { title: 'T', approvals: 9 }, 'approved'), 'approvals')).toEqual(['Approvals needed is 1 to 5'])
    expect(one('human.approval', { title: 'T', approvals: 2 }, 'approved').ok).toBe(true)
    expect(errorsOf(one('human.approval', {}, 'approved'), 'title')).toEqual(['What needs approval is required'])
  })

  it('names that become run values use letters, numbers and underscores', () => {
    expect(errorsOf(one('ai.extract', { text: 't', fields: ['order no'] }), 'fields')).toEqual(['Field names use letters, numbers and underscores, like order_number'])
    expect(errorsOf(one('ai.extract', { text: 't', fields: ['a', 'a'] }), 'fields')).toEqual(['"a" is listed twice'])
    expect(one('ai.extract', { text: 't', fields: ['order_no', 'city'] }).ok).toBe(true)
    expect(errorsOf(one('data.transform', { values: { 'bad name': '1' } }, 'out'), 'values')).toEqual(['Names use letters, numbers and underscores'])
    expect(one('data.transform', { values: { first: '$.items.0.name' } }, 'out').ok).toBe(true)
    expect(errorsOf(one('data.date', { op: 'add', name: 'bad name' }, 'out'), 'name')).toEqual(['Use letters, numbers and underscores'])
  })

  it('tags: up to 10 at a time', () => {
    expect(errorsOf(one('contact.tag', { tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }), 'tags')).toEqual(['Up to 10 tags at a time'])
    expect(one('contact.tag', { tags: ['vip'] }).ok).toBe(true)
  })

  it('a loop through a wait-until or an approval is allowed', () => {
    const v = validateGraph(g([n('t', 'trigger.manual'), n('w', 'flow.wait_until', { mode: 'time_of_day', time: '10:00' }), n('s', 'set', { values: { a: '1' } })], [e('t', 'out', 's'), e('s', 'out', 'w'), e('w', 'out', 's')]))
    expect(v.ok).toBe(true)
  })
})
