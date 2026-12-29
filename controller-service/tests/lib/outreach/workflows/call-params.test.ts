// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  createJob: vi.fn(), cancelJob: vi.fn(), completeJob: vi.fn(), failJob: vi.fn(), setJobStatus: vi.fn(),
  getAgent: vi.fn(), loadJobSkill: vi.fn(), createRun: vi.fn(), dialJobCall: vi.fn(), query: vi.fn(),
}))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({
  createJob: (...a: unknown[]) => h.createJob(...a), cancelJob: (...a: unknown[]) => h.cancelJob(...a), completeJob: (...a: unknown[]) => h.completeJob(...a),
  failJob: (...a: unknown[]) => h.failJob(...a), setJobStatus: (...a: unknown[]) => h.setJobStatus(...a),
}))
vi.mock('@controller/lib/outreach/agent/runs', () => ({ createRun: (...a: unknown[]) => h.createRun(...a) }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ dialJobCall: (...a: unknown[]) => h.dialJobCall(...a) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: (...a: unknown[]) => h.getAgent(...a), loadJobSkill: (...a: unknown[]) => h.loadJobSkill(...a) }))
vi.mock('@controller/lib/outreach/agent/invoke', () => ({ invokeTool: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({ MANDATORY_TOOLS: [] }))
vi.mock('@controller/lib/outreach/agent/limits', () => ({ effectiveLimits: () => ({}) }))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({ resolveRefs: async () => ({ refs: {}, errors: [] }) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))

import { agentInputs, callContext } from '@controller/lib/outreach/workflows/nodes/shared'
import { callPlace } from '@controller/lib/outreach/workflows/nodes/voice'

const NOW = new Date('2026-12-04T06:00:00.000Z')
const AGENT_ID = '11111111-1111-4111-8111-111111111111'
const INPUT = { business_name: 'Sri Ganesh Sweets', phone: '+919000000012', category: 'Sweet shop', source: 'google_maps', google_rating: 4.6, review_count: 312, years_running: 12, city: 'Madurai' }

const ctx = (config: Record<string, unknown>, o: { phone?: string; trigger?: Record<string, unknown> } = {}) =>
  ({
    config,
    now: NOW,
    contact: { id: 'c1', phone: o.phone ?? '+919000000012', language: 'en' },
    workflow: { id: 'w1', slug: 'w1' },
    run: { id: 'r1', steps: 1, source: 'manual', context: { trigger: { data: o.trigger ?? INPUT }, vars: {}, nodes: {} } },
    node: { id: 'n' },
    graph: { nodes: [{ id: 'n', type: 'call.place', config }], edges: [] },
    scope: {},
    allowedTools: [],
  }) as any

describe('callContext', () => {
  it('with an empty context gives the whole input as facts', () => {
    expect(callContext(ctx({ context: {} })).facts).toEqual({ ...INPUT })
    expect(callContext(ctx({})).facts).toMatchObject({ google_rating: 4.6, review_count: 312, years_running: 12, source: 'google_maps' })
  })

  it('uses the rendered context when it has keys, trimming names and dropping empties', () => {
    const jc = callContext(ctx({ context: { ' store ': 'Sri Ganesh', rating: 4.6, open: true, empty: '', blank: '  ', none: null, '': 'x' }, instruction: '  Pitch  ', language: 'ta' }))
    expect(jc).toEqual({ facts: { store: 'Sri Ganesh', rating: 4.6, open: true }, instruction: 'Pitch', language: 'ta' })
  })

  it('a test number\'s call carries when its run began', () => {
    const c = { ...ctx({ context: { rating: 4.6 } }), testRecipient: true }
    c.run.started_at = '2026-12-04T05:58:00.000Z'
    expect(callContext(c)).toEqual({ facts: { rating: 4.6 }, testRecipient: true, testSince: '2026-12-04T05:58:00.000Z' })
  })

  it('ignores a language it does not support', () => {
    expect(callContext(ctx({ language: 'xx' })).language).toBeUndefined()
  })

  it('caps values and keys and stringifies objects', () => {
    const jc = callContext(ctx({ context: { long: 'x'.repeat(500), obj: { a: 'y'.repeat(500) } } }))
    expect(String(jc.facts.long)).toHaveLength(300)
    expect(String(jc.facts.obj).length).toBeLessThanOrEqual(300)
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`k${i}`, i]))
    expect(Object.keys(callContext(ctx({ context: many })).facts)).toHaveLength(40)
    expect(callContext(ctx({ instruction: 'z'.repeat(2000) })).instruction).toHaveLength(1000)
  })

  // The live case of 7 Dec: a call named "Apple Store" on a lead row for Sri Ganesh Sweets quoted the sweet shop's 4.6★.
  it('takes listing numbers and place only for the business the lead row names', () => {
    const sweets = (config: Record<string, unknown>) => ({ ...ctx(config), contact: { id: 'c1', phone: '+919000000012', language: 'en', business_name: 'Sri Ganesh Sweets' } })
    const listing = { google_rating: 4.6, review_count: 312, address: '12 MG Road', city: 'Madurai', source: 'google_maps' }
    expect(callContext(sweets({ context: { business_name: 'Apple Store', ...listing } })).facts).toEqual({ business_name: 'Apple Store', city: 'Madurai', source: 'google_maps' })
    expect(callContext(sweets({ context: { business_name: 'Ganesh Sweets', ...listing } })).facts).toMatchObject({ google_rating: 4.6, review_count: 312, address: '12 MG Road' })
    expect(callContext(ctx({ context: { business_name: 'Apple Store', ...listing } })).facts).toMatchObject({ google_rating: 4.6 })
  })

  it('masks other phone numbers but keeps the recipient\'s own', () => {
    const jc = callContext(ctx({ context: { own: '+919000000012', other: '+919876543210', text: 'call 98765 43210 now' } }))
    expect(jc.facts.own).toBe('+919000000012')
    expect(jc.facts.other).toBe('••••3210')
    expect(String(jc.facts.text)).not.toContain('98765')
  })
})

describe('agentInputs', () => {
  const spec = { phone: { role: 'contact' }, who: { role: 'name' }, lang: { role: 'language' }, plan: { role: null } } as any

  it('fills roles from the recipient, the node and the trigger data, not contact columns', () => {
    const c = ctx({ language: 'ta', inputs: { plan: 'gold' } }, { trigger: { owner_name: 'Murugan' } })
    c.contact.owner_name = 'Column Name'
    expect(agentInputs(spec, c)).toEqual({ phone: '+919000000012', who: 'Murugan', lang: 'ta', plan: 'gold' })
    expect(agentInputs(spec, ctx({}, { trigger: { name: 'Asha', plan: 'basic' } }))).toMatchObject({ who: 'Asha', plan: 'basic' })
  })
})

describe('call.place with the recipient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.getAgent.mockResolvedValue({ status: 'active', archived: false, resolved: { skill: { meta: { inputs: {} } } } })
    h.createJob.mockResolvedValue({ job: { id: 'job1' }, created: true, errors: [] })
    h.loadJobSkill.mockResolvedValue({ versionId: 'v1', ref: 'a@v1' })
    h.createRun.mockResolvedValue({ job_id: 'job1' })
    h.dialJobCall.mockResolvedValue({ callId: 'call1' })
    h.query.mockResolvedValue({ rows: [] })
  })

  it('creates the job with the phone, the contact and the context, with no role: contact input needed', async () => {
    const r: any = await callPlace.execute(ctx({ skillId: AGENT_ID, context: {}, instruction: 'Pitch' }))
    expect(r.kind).toBe('wait')
    expect(h.createJob.mock.calls[0][0]).toMatchObject({
      skillId: AGENT_ID,
      phone: '+919000000012',
      contactId: 'c1',
      inputs: {},
      context: { facts: { business_name: 'Sri Ganesh Sweets', google_rating: 4.6, review_count: 312 }, instruction: 'Pitch' },
    })
  })

  it('carries a Gemini Live engine on the job context, and none for the pipeline', async () => {
    await callPlace.execute(ctx({ skillId: AGENT_ID, voiceEngine: 'gemini_live', liveModel: 'google:gemini-4-live', liveVoice: 'Kore' }))
    expect(h.createJob.mock.calls[0][0].context.voiceEngine).toEqual({ kind: 'gemini_live', provider: 'google', model: 'gemini-4-live', voice: 'Kore' })
    await callPlace.execute(ctx({ skillId: AGENT_ID, voiceEngine: 'gemini_live', liveModel: 'not a model' }))
    expect(h.createJob.mock.calls[1][0].context.voiceEngine).toEqual({ kind: 'gemini_live' })
    await callPlace.execute(ctx({ skillId: AGENT_ID, voiceEngine: 'pipeline', liveModel: 'google:gemini-4-live' }))
    expect(h.createJob.mock.calls[2][0].context).not.toHaveProperty('voiceEngine')
  })

  it('an empty recipient phone takes the failed exit', async () => {
    expect(await callPlace.execute(ctx({ skillId: AGENT_ID }, { phone: '' }))).toEqual({ kind: 'next', port: 'failed', output: { error: 'no_recipient' } })
    expect(h.createJob).not.toHaveBeenCalled()
  })

  it('a number not cleared for an advertising call ends the run quietly with the reason in words, the job released', async () => {
    const unchecked = 'Not called: this number is not checked against the do-not-disturb list yet'
    h.cancelJob.mockResolvedValue(undefined)
    h.dialJobCall.mockResolvedValue({ fail: 'dnd_unchecked' })
    expect(await callPlace.execute(ctx({ skillId: AGENT_ID }))).toEqual({ kind: 'end', outcome: 'dnd_unchecked', output: { reason: unchecked }, result: { reason: unchecked } })
    expect(h.cancelJob).toHaveBeenCalledWith('job1', 'workflow:w1', 'dial_dnd_unchecked', NOW)
    h.dialJobCall.mockResolvedValue({ fail: 'dnd' })
    expect(await callPlace.execute(ctx({ skillId: AGENT_ID }))).toMatchObject({ kind: 'end', outcome: 'dnd', result: { reason: 'Not called: this number is on the do-not-disturb list' } })
  })
})

describe('call.place when the call ends', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.query.mockResolvedValue({ rows: [] })
    h.completeJob.mockResolvedValue(undefined)
    h.failJob.mockResolvedValue(undefined)
  })
  const ended = (data: Record<string, unknown>) => ({ kind: 'call.ended', subjectType: 'contact', subjectId: 'c1', data: { callId: 'call1', ...data } }) as any
  const waiting = () => {
    const c = ctx({ skillId: AGENT_ID })
    c.run.context.nodes.n = { callId: 'call1', jobId: 'job1' }
    return c
  }

  it('marks a call cut off when the line went, on their side or ours, before it reached an outcome', async () => {
    const r1: any = await callPlace.resume!(waiting(), ended({ answered: true, status: 'completed', hangupBy: 'caller', endReason: 'remote_hangup' }))
    expect(r1.output).toMatchObject({ answered: true, outcome: null, cutOff: true })
    const r2: any = await callPlace.resume!(waiting(), ended({ answered: true, status: 'failed', hangupBy: 'system', endReason: 'restart' }))
    expect(r2.output.cutOff).toBe(true)
    // The agent ended it, it reached an outcome, or nobody picked up: not cut off.
    for (const d of [{ answered: true, status: 'completed', hangupBy: 'agent' }, { answered: true, status: 'completed', hangupBy: 'caller', outcome: 'not_interested' }, { answered: false, status: 'no_answer', hangupBy: 'caller' }]) {
      const r: any = await callPlace.resume!(waiting(), ended(d))
      expect(r.output).not.toHaveProperty('cutOff')
    }
  })
})
