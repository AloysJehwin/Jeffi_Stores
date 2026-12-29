import { describe, expect, it } from 'vitest'
import { isRealStep, orderedSteps, profileOf, stepKind } from '@controller/lib/outreach/kpis/profile'
import { NODE_MANIFEST } from '@controller/lib/outreach/workflows/node-manifest'
import type { WorkflowEdge, WorkflowNode } from '@controller/lib/outreach/workflows/types'

const node = (id: string, type: string, x: number, y = 0, o: Partial<WorkflowNode> = {}): WorkflowNode => ({ id, type, config: {}, position: { x, y }, ...o })
const edge = (from: string, to: string, kind?: WorkflowEdge['kind']): WorkflowEdge => ({ id: `${from}-${to}`, from, fromPort: 'out', to, ...(kind ? { kind } : {}) })

describe('stepKind', () => {
  it('names the channel a node works through', () => {
    const kinds = Object.fromEntries(
      ['call.place', 'agent.voice', 'trigger.call', 'phone_call', 'whatsapp.template', 'link.send', 'sms.template', 'email.send', 'gmail.reply', 'showcase.build', 'showcase', 'logic.if'].map(t => [t, stepKind(t)])
    )
    expect(kinds).toEqual({
      'call.place': 'call',
      'agent.voice': 'call',
      'trigger.call': 'call',
      phone_call: 'call',
      'whatsapp.template': 'whatsapp',
      'link.send': 'whatsapp',
      'sms.template': 'sms',
      'email.send': 'email',
      'gmail.reply': 'email',
      'showcase.build': 'showcase',
      showcase: 'showcase',
      'logic.if': 'other',
    })
  })

  it("knows today's sending and calling steps", () => {
    const types = ['whatsapp', 'message.send', 'sms', 'send_email', 'google.gmail', 'core.emailSend', 'call_flow']
    expect(Object.fromEntries(types.map(t => [t, stepKind(t)]))).toEqual({
      whatsapp: 'whatsapp',
      'message.send': 'whatsapp',
      sms: 'sms',
      send_email: 'email',
      'google.gmail': 'email',
      'core.emailSend': 'email',
      call_flow: 'call',
    })
  })

  it('gives every sending or calling node of the registry its channel, so a new one is not missed', () => {
    const channels = ['whatsapp', 'sms', 'email']
    const wrong = Object.entries(NODE_MANIFEST).flatMap(([type, s]) => {
      if (s.trigger || s.subNode) return []
      const kind = stepKind(type)
      const email = s.app === 'Gmail' || s.app === 'Email' || s.n8nType === 'n8n-nodes-base.emailSend'
      const right = s.category === 'voice' ? kind === 'call' : email ? kind === 'email' : s.app === 'SMS' ? kind === 'sms' : s.app === 'WhatsApp' ? kind === 'whatsapp' : s.category === 'message' ? channels.includes(kind) : true
      return right ? [] : [`${type}: ${kind}`]
    })
    expect(wrong).toEqual([])
    // The registry still holds the steps this reads, so the check above has something to check.
    expect(['whatsapp', 'sms', 'send_email', 'google.gmail', 'core.emailSend', 'call_flow', 'phone_call'].filter(t => !NODE_MANIFEST[t])).toEqual([])
  })
})

describe('profileOf', () => {
  it('lists the channels of the enabled nodes and whether one parks the run', () => {
    const graph = {
      nodes: [node('t', 'trigger.list', 0), node('c', 'call.place', 1), node('w', 'whatsapp.template', 2), node('r', 'wait.reply', 3), node('e', 'email.send', 4, 0, { disabled: true })],
      edges: [],
    }
    expect(profileOf(graph)).toEqual({ calls: true, whatsapp: true, sms: false, email: false, showcase: false, waits: true })
  })

  it("gives a workflow of today's steps the channels they use", () => {
    const graph = { nodes: [node('t', 'trigger.manual', 0), node('w', 'whatsapp', 1), node('s', 'sms', 2), node('e', 'send_email', 3), node('c', 'call_flow', 4)], edges: [] }
    expect(profileOf(graph)).toMatchObject({ calls: true, whatsapp: true, sms: true, email: true, showcase: false })
  })

  it('is empty without a graph', () => {
    expect(profileOf(null)).toEqual({ calls: false, whatsapp: false, sms: false, email: false, showcase: false, waits: false })
  })
})

describe('isRealStep', () => {
  it('keeps steps and drops sub-nodes, data, logic and plumbing', () => {
    const real = ['trigger.manual', 'call.place', 'wait.reply', 'logic.if', 'data.filter', 'flow.noop', 'agent.voice', 'voice.tts', 'some.future_node'].filter(isRealStep)
    expect(real).toEqual(['trigger.manual', 'call.place', 'wait.reply', 'some.future_node'])
  })
})

describe('orderedSteps', () => {
  it('walks from the trigger along main edges, branches by place, then loose nodes; no sub-nodes', () => {
    const graph = {
      nodes: [
        node('loose', 'notify.staff', 50, 500),
        node('wait', 'wait.reply', 800),
        node('sms', 'sms.template', 600, 200),
        node('wa', 'whatsapp.template', 600, 0),
        node('if', 'logic.if', 400),
        node('agent', 'agent.voice', 200, 300),
        node('call', 'call.place', 200),
        node('start', 'trigger.list', 0),
      ],
      edges: [edge('start', 'call'), edge('agent', 'call', 'agent'), edge('call', 'if'), edge('if', 'sms'), edge('if', 'wa'), edge('wa', 'wait')],
    }
    expect(orderedSteps(graph).map(n => n.id)).toEqual(['start', 'call', 'if', 'wa', 'sms', 'wait', 'loose'])
  })

  it('still lists a loop nothing leads into, and an empty graph gives nothing', () => {
    const graph = { nodes: [node('a', 'whatsapp.text', 300), node('b', 'flow.wait', 100)], edges: [edge('a', 'b'), edge('b', 'a')] }
    expect(orderedSteps(graph).map(n => n.id)).toEqual(['b', 'a'])
    expect(orderedSteps(null)).toEqual([])
    expect(orderedSteps({ nodes: undefined as never, edges: undefined as never })).toEqual([])
  })
})
