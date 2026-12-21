import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ aiChat: vi.fn(), query: vi.fn(), recordEvent: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: (...a: unknown[]) => h.aiChat(...a) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: h.recordEvent }))
vi.mock('@controller/lib/outreach/workflows/nodes/voice', () => ({ callPlace: {} }))
vi.mock('@controller/lib/outreach/workflows/nodes/inbound', () => ({ callAnswer: {} }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ actorOf: (ctx: any) => `workflow:${ctx.workflow.id}`, errText: (e: any) => String(e?.message || 'error') }))
vi.mock('@controller/lib/team-whatsapp/timeline', () => import('./team-timeline-stub'))

import { OUTREACH_FLAGS } from '@/lib/filters/entities/outreach-contacts-flags'
import { saveCallFlags } from '@controller/lib/outreach/call-flags'
import { flagFields, flagList, flagValues, flagWords, pickFlags, READY_FLAGS } from '@controller/lib/outreach/flags'
import { outputFields } from '@controller/lib/outreach/workflows/node-manifest/attach'
import { asItem } from '@controller/lib/outreach/workflows/nodes/phone-call'

const ready = READY_FLAGS.map(f => ({ ...f, type: 'string' as const }))
const spec = [
  { name: 'outcome', type: 'string', description: '', values: ['interested', 'callback'] },
  { name: 'callbackAt', type: 'string', description: '' },
  ...ready.filter(f => f.name === 'interest' || f.name === 'mood'),
]

beforeEach(() => {
  vi.resetAllMocks()
  h.query.mockResolvedValue({ rows: [{ contact_id: 'c1' }] })
})

describe('flags', () => {
  it('are the text fields with allowed values, other than outcome', () => {
    expect(flagFields(outputFields([...spec, { name: 'age', type: 'number', values: ['1'] }])).map(f => f.name)).toEqual(['interest', 'mood'])
  })

  it('keep only a declared value of a declared field', () => {
    expect(pickFlags(outputFields(spec), { outcome: 'callback', callbackAt: 'x', interest: 'partially_interested', mood: 'bored', other: 'y' })).toEqual({ interest: 'partially_interested' })
  })

  it('read a call’s and a contact’s shape, ready-made ones first', () => {
    const flags = { budget: 'high', mood: { value: 'angry', at: '', callId: 'k1' }, interest: { value: 'interested' }, bad: 3 }
    expect(flagValues(flags)).toEqual({ budget: 'high', mood: 'angry', interest: 'interested' })
    expect(flagList(flags).map(f => f.name)).toEqual(['interest', 'mood', 'budget'])
    expect(flagValues(null)).toEqual({})
    expect(flagWords('call_window')).toBe('Call window')
  })

  it('the ready-made ones survive the node’s own limits, and the contacts filter offers the same', () => {
    expect(outputFields(ready)).toEqual(ready)
    expect(Object.fromEntries(READY_FLAGS.map(f => [f.name, f.values]))).toEqual(OUTREACH_FLAGS)
  })
})

describe('saveCallFlags', () => {
  it('writes the call and its contact in one statement, then the event', async () => {
    await saveCallFlags('k1', { mood: 'friendly' }, 'workflow:w1')
    expect(h.query).toHaveBeenCalledTimes(1)
    const [sql, params] = h.query.mock.calls[0]
    expect(params).toEqual(['k1', '{"mood":"friendly"}'])
    expect(sql).toContain('flags IS DISTINCT FROM $2::jsonb')
    expect(sql).not.toMatch(/status|opted_out|dnd|consent|suppress/i)
    expect(h.recordEvent).toHaveBeenCalledWith('c1', 'call_flagged', { callId: 'k1', actor: 'workflow:w1', data: { mood: 'friendly' } })
  })

  it('records nothing when the same flags were already there, and never throws', async () => {
    h.query.mockResolvedValueOnce({ rows: [] })
    await saveCallFlags('k1', { mood: 'friendly' })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.query.mockRejectedValueOnce(new Error('down'))
    await saveCallFlags('k1', { mood: 'friendly' })
    await saveCallFlags('k1', {})
    expect(h.query).toHaveBeenCalledTimes(2)
    expect(h.recordEvent).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})

describe('a finished call', () => {
  const graph = {
    nodes: [
      { id: 'call', type: 'phone_call', config: { operation: 'place' } },
      { id: 'agent', type: 'ai_agent', config: {} },
      { id: 'out', type: 'structured_output', config: { fields: spec } },
    ],
    edges: [{ id: 'e1', kind: 'agent', from: 'agent', fromPort: 'out', to: 'call' }, { id: 'e2', kind: 'output', from: 'out', fromPort: 'out', to: 'agent' }],
  }
  const finish = (output: Record<string, unknown>, run: Record<string, unknown> = {}) =>
    asItem({ execute: vi.fn(), resume: async () => ({ port: 'out', output }) } as any).resume!({ graph, node: graph.nodes[0], config: {}, run, workflow: { id: 'w1' } } as any, { kind: 'call.ended', data: {} } as any)
  const answered = { callId: 'k1', answered: true, status: 'completed', outcome: 'interested', callbackAt: null, transcriptText: 'user: tell me more' }

  it('keeps the flags read in the one request that reads the other fields', async () => {
    h.aiChat.mockResolvedValue({ content: '{"interest":"partially_interested","mood":"friendly"}' })
    const r = (await finish(answered)) as { output: Record<string, unknown> }
    expect(r.output.output).toEqual({ interest: 'partially_interested', mood: 'friendly', outcome: 'interested' })
    expect(h.aiChat).toHaveBeenCalledTimes(1)
    expect(h.query.mock.calls[0][1]).toEqual(['k1', '{"interest":"partially_interested","mood":"friendly"}'])
  })

  it('keeps nothing for a dry run or an unanswered call', async () => {
    h.aiChat.mockResolvedValue({ content: '{"interest":"interested"}' })
    await finish(answered, { is_dry: true })
    await finish({ ...answered, answered: false, status: 'no_answer' })
    expect(h.query).not.toHaveBeenCalled()
  })
})
