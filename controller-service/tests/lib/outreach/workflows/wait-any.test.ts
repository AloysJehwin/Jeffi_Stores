import { describe, it, expect, vi } from 'vitest'

vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  at: (n: Date, m: number) => new Date(n.getTime() + m * 60_000),
  minutesOf: (v: unknown, f: number) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : f),
}))

import { waitAny } from '@controller/lib/outreach/workflows/nodes/wait-any'
import { waitEvent } from '@controller/lib/outreach/workflows/nodes/wait'
import { nodePorts } from '@controller/lib/outreach/workflows/node-manifest'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'

const NOW = new Date('2026-12-02T06:00:00.000Z')
const ctx = (config: Record<string, unknown>) => ({ config, now: NOW }) as any
const ev = (kind: string, data: Record<string, unknown> = {}) => ({ kind, subjectType: 'contact', subjectId: 'c1', data, at: NOW.toISOString() }) as any

describe('wait.any', () => {
  it('parks the run on all the events at once, with the timeout', async () => {
    const r: any = await waitAny.execute(ctx({ events: ['whatsapp.reply', 'call.ended', 'custom'], name: 'helpdesk.closed', timeoutMinutes: 30 }))
    expect(r).toEqual({
      kind: 'wait',
      wait: { event: 'whatsapp.reply', events: ['whatsapp.reply', 'call.ended', 'custom'], match: {}, timeoutAt: '2026-12-02T06:30:00.000Z' },
      output: { events: ['whatsapp.reply', 'call.ended', 'custom'] },
    })
  })

  it('defaults the timeout to a day', async () => {
    const r: any = await waitAny.execute(ctx({ events: ['webhook'] }))
    expect(r.wait.timeoutAt).toBe('2026-12-03T06:00:00.000Z')
  })

  it('fails when nothing valid is chosen, or a custom event has no name', async () => {
    expect(await waitAny.execute(ctx({ events: [] }))).toEqual({ kind: 'fail', error: 'no_events' })
    expect(await waitAny.execute(ctx({ events: ['approval.decided', 'workflow.finished', 'nope'] }))).toEqual({ kind: 'fail', error: 'no_events' })
    expect(await waitAny.execute(ctx({ events: ['custom'], name: ' ' }))).toEqual({ kind: 'fail', error: 'no_event_name' })
  })

  it('takes the exit named for the event that arrived, with its data', () => {
    const c = ctx({ events: ['whatsapp.reply', 'call.ended'] })
    expect(waitAny.resume!(c, ev('whatsapp.reply', { text: 'hello', messageId: 'm1' }))).toEqual({ port: 'whatsapp.reply', output: { text: 'hello', messageId: 'm1', event: 'whatsapp.reply' } })
    expect(waitAny.resume!(c, ev('call.ended', { callId: 'x' }))).toEqual({ port: 'call.ended', output: { callId: 'x', event: 'call.ended' } })
  })

  it('takes timeout when time runs out', () => {
    expect(waitAny.resume!(ctx({ events: ['webhook'] }), 'timeout')).toEqual({ port: 'timeout', output: { timedOut: true } })
  })

  it('keeps waiting for an event it was not asked about', () => {
    expect(waitAny.resume!(ctx({ events: ['whatsapp.reply'] }), ev('webhook'))).toEqual({ keepWaiting: true })
  })

  it('a custom event counts only under its own name', () => {
    const c = ctx({ events: ['whatsapp.reply', 'custom'], name: 'helpdesk.closed' })
    expect(waitAny.resume!(c, ev('custom', { name: 'other' }))).toEqual({ keepWaiting: true })
    expect(waitAny.resume!(c, ev('custom', { name: 'helpdesk.closed', reason: 'solved' }))).toEqual({ port: 'custom', output: { name: 'helpdesk.closed', reason: 'solved', event: 'custom' } })
  })
})

describe('wait.any ports and validation', () => {
  it('has one exit per chosen event, plus timeout, and only for valid events', () => {
    expect(nodePorts({ type: 'wait.any', config: { events: ['whatsapp.reply', 'custom', 'whatsapp.reply', 'approval.decided', 'nope', 7] } })).toEqual(['whatsapp.reply', 'custom', 'timeout'])
    expect(nodePorts({ type: 'wait.any', config: {} })).toEqual(['timeout'])
  })

  const graph = (config: Record<string, unknown>) => ({
    nodes: [
      { id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
      { id: 'w', type: 'wait.any', config, position: { x: 0, y: 0 } },
      { id: 'e', type: 'end', config: { outcome: 'x' }, position: { x: 0, y: 0 } },
    ],
    edges: [
      { id: '1', from: 't', fromPort: 'out', to: 'w' },
      { id: '2', from: 'w', fromPort: 'timeout', to: 'e' },
    ],
  })
  const errors = (config: Record<string, unknown>) => validateGraph(graph(config)).errors.filter(e => e.nodeId === 'w').map(e => `${e.field}: ${e.message}`)

  it('accepts a good config', () => {
    expect(errors({ events: ['whatsapp.reply', 'webhook'], timeoutMinutes: 60 })).toEqual([])
    expect(errors({ events: ['custom'], name: 'helpdesk.closed', timeoutMinutes: 60 })).toEqual([])
  })

  it('needs events, known ones, at most six, and a name for a custom one', () => {
    expect(errors({ events: [], timeoutMinutes: 60 })).toEqual(['events: Pick at least one event'])
    expect(errors({ events: ['approval.decided'], timeoutMinutes: 60 })).toEqual(['events: Events has an unknown choice'])
    expect(errors({ events: ['whatsapp.reply', 'call.ended', 'site.ready', 'site.published', 'agent.finished', 'webhook', 'custom'], name: 'x', timeoutMinutes: 60 })).toEqual(['events: Wait for up to 6 events at once'])
    expect(errors({ events: ['custom'], timeoutMinutes: 60 })).toEqual(['name: A custom event needs a name'])
    expect(errors({ events: ['custom'], name: 'has space', timeoutMinutes: 60 })).toEqual(['name: An event name uses letters, numbers, dots, dashes and underscores'])
  })
})

describe('wait.event with a custom event', () => {
  it('waits for the name', async () => {
    const r: any = await waitEvent.execute(ctx({ event: 'custom', name: 'helpdesk.closed', timeoutMinutes: 10 }))
    expect(r.wait).toEqual({ event: 'custom', match: { name: 'helpdesk.closed' }, timeoutAt: '2026-12-02T06:10:00.000Z' })
  })

  it('fails without a name; other events still match nothing in particular', async () => {
    expect(await waitEvent.execute(ctx({ event: 'custom', name: '' }))).toEqual({ kind: 'fail', error: 'no_event_name' })
    expect(((await waitEvent.execute(ctx({ event: 'webhook' }))) as any).wait.match).toEqual({})
  })

  it('validation asks for the name', () => {
    const g = {
      nodes: [
        { id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
        { id: 'w', type: 'wait.event', config: { event: 'custom', timeoutMinutes: 5 }, position: { x: 0, y: 0 } },
      ],
      edges: [{ id: '1', from: 't', fromPort: 'out', to: 'w' }],
    }
    expect(validateGraph(g).errors.map(e => e.message)).toContain('A custom event needs a name')
  })
})
