import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  at: (n: Date, m: number) => new Date(n.getTime() + m * 60_000),
  minutesOf: (v: unknown, f: number) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : f),
}))

import { waitEvent } from '@controller/lib/outreach/workflows/nodes/wait'
import { waitAny } from '@controller/lib/outreach/workflows/nodes/wait-any'
import { flowWait } from '@controller/lib/outreach/workflows/nodes/wait-node'

const NOW = new Date('2026-12-29T06:00:00.000Z')
const STARTED = '2026-12-29T05:00:00.000Z'
const ctx = (config: Record<string, unknown>, nodes: Record<string, unknown> = {}, o: { dry?: boolean } = {}) =>
  ({ config, now: NOW, dry: o.dry, contact: { id: 'c1' }, run: { id: 'r1', started_at: STARTED, context: { vars: {}, nodes, trigger: { data: {} } } }, node: { id: 'watch' }, workflow: { id: 'w1' } }) as any
const data = (o: Record<string, unknown> = {}) => ({
  contactId: 'c1',
  messageId: 'om-1',
  channel: 'whatsapp',
  template: 'showcase_preview',
  reason: 'not on WhatsApp',
  reasonKey: 'not_on_whatsapp',
  runId: 'r1',
  sentAt: '2026-12-29T05:30:00.000Z',
  ...o,
})
const failed = (o: Record<string, unknown> = {}) => ({ kind: 'message.failed' as const, subjectType: 'contact' as const, subjectId: 'c1', data: data(o) })
const EVENTS = { resume: 'events', events: ['site.published', 'message.failed'], timeoutMinutes: 60 }
const woke = (o: Record<string, unknown> = {}) => ({ ...data(o), failedMessageId: 'om-1', failedSeen: ['om-1'], event: 'message.failed', resumedBy: 'message.failed', resumedAt: NOW.toISOString() })

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
})

describe('Wait on events, and a message of ours that fails', () => {
  it('parks listening for it; a wait not about it is left as it was', async () => {
    expect(await flowWait.execute(ctx(EVENTS))).toEqual({
      kind: 'wait',
      wait: { event: 'site.published', events: ['site.published', 'message.failed'], match: {}, timeoutAt: '2026-12-29T07:00:00.000Z' },
      output: { events: ['site.published', 'message.failed'] },
    })
    expect(h.query.mock.calls[0][1]).toEqual(['c1', new Date('2026-12-29T04:59:59.000Z')])
    await flowWait.execute(ctx({ resume: 'events', events: ['site.published'] }))
    expect(h.query).toHaveBeenCalledTimes(1)
  })

  it('a failure of this run wakes it with the reason; one of another run, from before the run, or already acted on does not', () => {
    expect(flowWait.resume!(ctx(EVENTS), failed())).toEqual({ port: 'out', output: woke() })
    expect(flowWait.resume!(ctx(EVENTS), failed({ runId: 'r2' }))).toEqual({ keepWaiting: true })
    expect(flowWait.resume!(ctx(EVENTS), failed({ sentAt: '2026-12-29T04:00:00.000Z' }))).toEqual({ keepWaiting: true })
    expect(flowWait.resume!(ctx(EVENTS, { lost: { failedMessageId: 'om-1' } }), failed())).toEqual({ keepWaiting: true })
  })

  it('a failure from before it parked wakes it at once; back at the wait after the team was told, the same one does not', async () => {
    h.query.mockResolvedValue({ rows: [{ data: data() }] })
    expect(await flowWait.execute(ctx(EVENTS))).toEqual({ kind: 'next', port: 'out', output: woke() })
    expect(await flowWait.execute(ctx(EVENTS, { watch: woke() }))).toMatchObject({ kind: 'wait', output: { events: EVENTS.events, failedSeen: ['om-1'] } })
  })

  it('a dry run does not look for one', async () => {
    expect(await flowWait.execute(ctx(EVENTS, {}, { dry: true }))).toMatchObject({ kind: 'wait' })
    expect(h.query).not.toHaveBeenCalled()
  })
})

describe('wait.any and wait.event on a failed message', () => {
  it('wait.any takes its "message.failed" exit', async () => {
    const config = { events: ['whatsapp.reply', 'message.failed'], timeoutMinutes: 30 }
    expect(((await waitAny.execute(ctx(config))) as any).wait.events).toEqual(['whatsapp.reply', 'message.failed'])
    expect(waitAny.resume!(ctx(config), failed())).toEqual({ port: 'message.failed', output: { ...data(), failedMessageId: 'om-1', failedSeen: ['om-1'], event: 'message.failed' } })
    expect(waitAny.resume!(ctx(config), failed({ runId: 'r2' }))).toEqual({ keepWaiting: true })
    h.query.mockResolvedValueOnce({ rows: [{ data: data({ messageId: 'om-2' }) }] })
    expect(await waitAny.execute(ctx(config))).toMatchObject({ kind: 'next', port: 'message.failed', output: { failedMessageId: 'om-2', reason: 'not on WhatsApp' } })
  })

  it('wait.event takes "event" with the reason', async () => {
    const config = { event: 'message.failed', timeoutMinutes: 30 }
    expect(await waitEvent.execute(ctx(config))).toEqual({ kind: 'wait', wait: { event: 'message.failed', match: {}, timeoutAt: '2026-12-29T06:30:00.000Z' } })
    expect(waitEvent.resume!(ctx(config), failed())).toEqual({ port: 'event', output: { ...data(), failedMessageId: 'om-1', failedSeen: ['om-1'] } })
    expect(waitEvent.resume!(ctx(config, { other: { failedSeen: ['om-1'] } }), failed())).toEqual({ keepWaiting: true })
    h.query.mockResolvedValueOnce({ rows: [{ data: data() }] })
    expect(await waitEvent.execute(ctx(config))).toEqual({ kind: 'next', port: 'event', output: { ...data(), failedMessageId: 'om-1', failedSeen: ['om-1'] } })
  })
})
