import { describe, expect, it } from 'vitest'
import type { ChannelCounts } from '@controller/lib/outreach/kpis/load'
import { resultKpis, workflowKpis, workflowSteps, type StepStat } from '@controller/lib/outreach/kpis/workflow'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import type { WorkflowNode } from '@controller/lib/outreach/workflows/types'

const node = (id: string, type: string, x: number, o: Partial<WorkflowNode> = {}): WorkflowNode => ({ id, type, config: {}, position: { x, y: 0 }, ...o })
const stat = (nodeId: string, type: string, o: Partial<StepStat> = {}): StepStat => ({
  nodeId,
  type,
  runs: 0,
  failed: 0,
  held: 0,
  retries: 0,
  topError: null,
  waited: 0,
  stillWaiting: 0,
  waitP50Ms: null,
  waitP90Ms: null,
  ...o,
})
const NO_MESSAGES = { sent: 0, failed: 0, delivered: 0, read: 0, reached: 0, replied: 0, converted: 0 }
const counts = (o: { showcase?: Partial<ChannelCounts['showcase']>; signups?: Partial<ChannelCounts['signups']> } = {}): ChannelCounts => ({
  whatsapp: NO_MESSAGES,
  sms: NO_MESSAGES,
  email: { sent: 0, failed: 0, reached: 0, converted: 0 },
  optedOut: { whatsapp: 0, calls: 0 },
  showcase: { previews: 0, previewContacts: 0, previewOpens: null, published: 0, visits: 0, enquiries: 0, ...o.showcase },
  signups: { claimed: 0, paid: 0, transferred: 0, ...o.signups },
})

const graph = {
  nodes: [
    node('t', 'trigger.list', 0),
    node('c', 'call.place', 100),
    node('i', 'logic.if', 200),
    node('w', 'whatsapp.template', 300),
    node('r', 'wait.reply', 400, { label: 'Wait for a yes' }),
    node('e', 'email.send', 500, { disabled: true }),
  ],
  edges: [
    { id: '1', from: 't', fromPort: 'out', to: 'c' },
    { id: '2', from: 'c', fromPort: 'out', to: 'i' },
    { id: '3', from: 'i', fromPort: 'true', to: 'w' },
    { id: '4', from: 'w', fromPort: 'out', to: 'r' },
    { id: '5', from: 'r', fromPort: 'out', to: 'e' },
  ],
}
const stats = [
  stat('t', 'trigger.list', { runs: 10 }),
  stat('c', 'call.place', { runs: 10, failed: 2, held: 1, retries: 3, topError: 'No answer' }),
  stat('i', 'logic.if', { runs: 8 }),
  stat('w', 'whatsapp.template', { runs: 6 }),
  stat('r', 'wait.reply', { runs: 6, waited: 6, stillWaiting: 2, waitP50Ms: 60_000, waitP90Ms: 3_600_000 }),
  stat('gone', 'sms.template', { runs: 3, failed: 3, topError: 'Template paused' }),
]

describe('workflowSteps', () => {
  it('builds the funnel of the real enabled steps in run order, as shares of the runs started', () => {
    const { funnel } = workflowSteps(graph, stats)
    expect(funnel.map(s => [s.nodeId, s.runs, s.ofFirst])).toEqual([
      ['t', 10, 1],
      ['c', 10, 1],
      ['w', 6, 0.6],
      ['r', 6, 0.6],
    ])
    expect(funnel[1]).toMatchObject({ label: nodeSpec('call.place')!.label, kind: 'call', failRate: 0.2 })
    expect(funnel[3]).toMatchObject({ label: 'Wait for a yes', kind: 'other' })
  })

  it('lists failures worst first, a node since removed included, and the steps that wait', () => {
    const { failures, waits } = workflowSteps(graph, stats)
    expect(failures.map(f => [f.nodeId, f.failed, f.held, f.retries, f.topError])).toEqual([
      ['gone', 3, 0, 0, 'Template paused'],
      ['c', 2, 1, 3, 'No answer'],
    ])
    expect(failures[0]).toMatchObject({ label: nodeSpec('sms.template')!.label, failRate: 1 })
    // A call parks the run until it ends, so the call step is a wait step too.
    expect(waits.map(w => [w.nodeId, w.waited, w.stillWaiting, w.waitP50Ms, w.waitP90Ms])).toEqual([
      ['c', 0, 0, null, null],
      ['r', 6, 2, 60_000, 3_600_000],
    ])
  })

  it('keeps the wait steps no run reached, and has nothing to share out without runs', () => {
    const { funnel, failures, waits } = workflowSteps(graph, [])
    expect(funnel.map(s => [s.runs, s.ofFirst])).toEqual([
      [0, null],
      [0, null],
      [0, null],
      [0, null],
    ])
    expect(failures).toEqual([])
    expect(waits.map(w => [w.nodeId, w.waited])).toEqual([
      ['c', 0],
      ['r', 0],
    ])
  })

  it("counts how each WhatsApp question went from the ask step's exits", () => {
    const ask = { nodes: [node('t', 'trigger.list', 0), node('a', 'whatsapp.ask', 100, { label: 'Ask for photos' }), node('q', 'whatsapp.ask', 200)], edges: [{ id: '1', from: 't', fromPort: 'out', to: 'a' }, { id: '2', from: 'a', fromPort: 'answered', to: 'q' }] }
    const { asks } = workflowSteps(ask, [
      stat('t', 'trigger.list', { runs: 8 }),
      stat('a', 'whatsapp.ask', { runs: 8, waited: 8, stillWaiting: 1, waitP50Ms: 90_000, exits: { answered: 5, noAnswer: 1, stopped: 1 } }),
    ])
    expect(asks).toEqual([
      { nodeId: 'a', label: 'Ask for photos', asked: 8, answered: 5, noAnswer: 1, stopped: 1, stillWaiting: 1, answerRate: 5 / 8, waitP50Ms: 90_000 },
      { nodeId: 'q', label: expect.any(String), asked: 0, answered: 0, noAnswer: 0, stopped: 0, stillWaiting: 0, answerRate: null, waitP50Ms: null },
    ])
    expect(workflowSteps(graph, stats).asks).toEqual([])
  })

  it('reads stats alone when the graph is gone', () => {
    const { funnel, failures } = workflowSteps(null, stats)
    expect(funnel).toEqual([])
    expect(failures.map(f => f.nodeId)).toEqual(['gone', 'c'])
  })
})

describe('resultKpis', () => {
  it('takes previews by contact, claims, moves and payments, with the calls cost per result', () => {
    const c = counts({ showcase: { previews: 12, previewContacts: 9, previewOpens: 6 }, signups: { claimed: 4, paid: 2, transferred: 1 } })
    expect(resultKpis(c, { costPaise: 10_000 })).toEqual({
      previews: 9,
      previewOpens: 6,
      claimed: 4,
      transferred: 1,
      paid: 2,
      costPaise: 10_000,
      costPerClaimPaise: 2500,
      costPerPaidPaise: 5000,
    })
  })

  it('adds the AI spent on sites to the cost of each result', () => {
    expect(resultKpis(counts({ signups: { claimed: 2, paid: 1 } }), { costPaise: 600 }, 400)).toMatchObject({ costPaise: 1000, costPerClaimPaise: 500, costPerPaidPaise: 1000 })
  })

  it('gives no cost per result without a recorded cost or a result', () => {
    expect(resultKpis(counts({ signups: { claimed: 3, paid: 1 } }), { costPaise: 0 })).toMatchObject({ costPerClaimPaise: null, costPerPaidPaise: null })
    expect(resultKpis(counts(), { costPaise: 500 })).toMatchObject({ previewOpens: null, costPerClaimPaise: null, costPerPaidPaise: null })
  })
})

describe('workflowKpis', () => {
  it('joins the profile, the steps and both periods of results', () => {
    const k = workflowKpis({
      graph,
      stats,
      counts: counts({ signups: { claimed: 2, paid: 1 } }),
      previousCounts: counts({ signups: { claimed: 1 } }),
      calls: { costPaise: 800 },
      previousCalls: { costPaise: 0 },
      siteSpendPaise: 200,
      previousSiteSpendPaise: 0,
    })
    expect(k.profile).toEqual({ calls: true, whatsapp: true, sms: false, email: false, showcase: false, waits: true })
    expect(k.steps?.funnel).toHaveLength(4)
    expect([k.results.claimed, k.results.costPerPaidPaise, k.previousResults.claimed, k.previousResults.costPerClaimPaise]).toEqual([2, 1000, 1, null])
  })

  it('has no steps when the filters split what the step log keeps', () => {
    const k = workflowKpis({ graph, stats: null, counts: counts(), previousCounts: counts(), calls: { costPaise: 0 }, previousCalls: { costPaise: 0 } })
    expect(k.steps).toBeNull()
  })
})
