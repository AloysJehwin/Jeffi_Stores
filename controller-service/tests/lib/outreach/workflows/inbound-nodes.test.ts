import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  query: vi.fn(),
  inboundCallOf: vi.fn(),
  claimInboundCall: vi.fn(),
  getAgent: vi.fn(),
  loadJobSkill: vi.fn(),
  createJob: vi.fn(),
  setJobStatus: vi.fn(),
  cancelJob: vi.fn(),
  createRun: vi.fn(),
  recordEvent: vi.fn(),
  compileCallAgent: vi.fn(),
  startRun: vi.fn(),
  resume: vi.fn(),
}))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/inbound-calls', () => ({ inboundCallOf: h.inboundCallOf, claimInboundCall: h.claimInboundCall }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: h.getAgent, loadJobSkill: h.loadJobSkill }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ createJob: h.createJob, setJobStatus: h.setJobStatus, cancelJob: h.cancelJob }))
vi.mock('@controller/lib/outreach/agent/runs', () => ({ createRun: h.createRun }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: h.recordEvent }))
vi.mock('@controller/lib/outreach/workflows/attach', () => ({ compileCallAgent: h.compileCallAgent, compileCallSpeech: async () => null, attachedAgent: () => null }))
vi.mock('@controller/lib/outreach/workflows/template', () => ({ renderTemplateAsync: async (v: unknown) => v }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: h.startRun }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  at: (now: Date, minutes: number) => new Date(now.getTime() + minutes * 60_000),
  minutesOf: (v: unknown, d: number) => (Number(v) > 0 ? Number(v) : d),
  errText: (e: unknown) => (e as Error)?.message ?? String(e),
  actorOf: () => 'workflow:wf-1',
  agentInputs: () => ({}),
}))
vi.mock('@controller/lib/outreach/workflows/nodes/voice', () => ({
  actor: () => ({ type: 'workflow', id: 'wf-1' }),
  attachedContext: () => ({}),
  bindCall: async (ctx: { config: Record<string, unknown> }) => {
    const attach = (await h.compileCallAgent()) as { skillId?: string } | null
    return { skillId: attach?.skillId ?? String(ctx.config.skillId ?? ''), attach, speech: null, memory: '', call: ctx }
  },
  jobRef: () => 'run-1:answer',
  jobSource: () => 'workflow',
  callPlace: { resume: (...a: unknown[]) => h.resume(...a) },
}))

import { callNumberMatches, startCallTriggeredRuns, INBOUND_EXECUTORS } from '@controller/lib/outreach/workflows/nodes/inbound'

const CALL = '55555555-5555-4555-8555-555555555555'
const NOW = new Date('2026-12-07T10:00:00.000Z')
const answer = INBOUND_EXECUTORS['call.answer']
const ctx = (over: Record<string, unknown> = {}) =>
  ({
    config: { callId: CALL, skillId: 'agent-1', timeoutMinutes: 30 },
    node: { id: 'answer', type: 'call.answer', config: {} },
    run: { id: 'run-1', steps: 4, is_dry: false, context: { trigger: { data: { callId: CALL } } } },
    workflow: { id: 'wf-1' },
    contact: { id: 'c1', phone: '+919800000001' },
    graph: { nodes: [], edges: [] },
    scope: {},
    now: NOW,
    ...over,
  }) as any

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
  h.inboundCallOf.mockResolvedValue({ contactId: 'c1', ended: false, runId: null })
  h.claimInboundCall.mockResolvedValue(true)
  h.getAgent.mockResolvedValue({ resolved: { skill: { meta: { inputs: {} } } } })
  h.loadJobSkill.mockResolvedValue({ versionId: 'v1', ref: 'agent@v1' })
  h.createJob.mockResolvedValue({ job: { id: 'job1' }, created: true, errors: [] })
  h.createRun.mockResolvedValue({ job_id: 'job1' })
  h.compileCallAgent.mockResolvedValue(null)
  h.recordEvent.mockResolvedValue(undefined)
  h.cancelJob.mockResolvedValue(undefined)
  h.setJobStatus.mockResolvedValue(undefined)
})

describe('trigger.call', () => {
  it('passes the call data on', async () => {
    const data = { callId: CALL, from: '+91••••0001', lastCall: null }
    expect(await INBOUND_EXECUTORS['trigger.call'].execute(ctx({ run: { context: { trigger: { data } } } }))).toEqual({ kind: 'next', port: 'out', output: data })
  })
})

describe('call.answer', () => {
  it('binds the call to its step, then waits for it to end', async () => {
    const r = await answer.execute(ctx())
    expect(r).toEqual({ kind: 'wait', wait: { event: 'call.ended', match: { callId: CALL }, timeoutAt: '2026-12-07T10:30:00.000Z' }, output: { callId: CALL, jobId: 'job1' } })
    expect(h.createJob).toHaveBeenCalledWith(expect.objectContaining({ skillId: 'agent-1', phone: '+919800000001', contactId: 'c1' }))
    expect(h.setJobStatus).toHaveBeenCalledWith('job1', 'active', expect.anything())
    expect(h.claimInboundCall).toHaveBeenCalledWith(CALL, 'c1', { runId: 'run-1', nodeId: 'answer', seq: 4 })
    expect(h.recordEvent).toHaveBeenCalledWith('c1', 'inbound_call_answered', expect.objectContaining({ callId: CALL }))
    // Binding is the last step: the agent run exists before voice-service is told to connect.
    expect(h.createRun.mock.invocationCallOrder[0]).toBeLessThan(h.claimInboundCall.mock.invocationCallOrder[0])
  })

  it('takes the agent attached under the node over its own field', async () => {
    h.compileCallAgent.mockResolvedValue({ skillId: 'attached-1' })
    await answer.execute(ctx())
    expect(h.getAgent).toHaveBeenCalledWith('attached-1')
  })

  it('waits on a dry key and touches nothing in a dry run', async () => {
    const r = await answer.execute(ctx({ dry: true }))
    expect(r).toMatchObject({ kind: 'wait', wait: { match: { callId: 'dry:run-1:answer' } }, output: { dry: true, wouldAnswer: { callId: CALL } } })
    expect(h.inboundCallOf).not.toHaveBeenCalled()
    expect(h.createJob).not.toHaveBeenCalled()
  })

  it.each([
    ['no contact', () => {}, { contact: { id: null, phone: null } }, 'no_recipient'],
    ['no such inbound call', () => h.inboundCallOf.mockResolvedValue(null), {}, 'no_inbound_call'],
    ['another caller’s call', () => h.inboundCallOf.mockResolvedValue({ contactId: 'c2', ended: false, runId: null }), {}, 'no_inbound_call'],
    ['the caller hung up', () => h.inboundCallOf.mockResolvedValue({ contactId: 'c1', ended: true, runId: null }), {}, 'caller_hung_up'],
    ['another run has it', () => h.inboundCallOf.mockResolvedValue({ contactId: 'c1', ended: false, runId: 'run-9' }), {}, 'call_taken'],
    ['the agent is gone', () => h.getAgent.mockResolvedValue(null), {}, 'agent_not_found'],
    ['the lookup throws', () => h.inboundCallOf.mockRejectedValue(new Error('db down')), {}, 'db down'],
  ])('leaves by failed before making a job: %s', async (_name, arrange, over, error) => {
    arrange()
    expect(await answer.execute(ctx(over))).toEqual({ kind: 'next', port: 'failed', output: { error } })
    expect(h.createJob).not.toHaveBeenCalled()
    expect(h.claimInboundCall).not.toHaveBeenCalled()
  })

  it.each([
    ['the caller is in another agent run', () => h.createRun.mockResolvedValue({ job_id: 'other' }), 'contact_in_agent_run'],
    ['the call ended or was taken while binding', () => h.claimInboundCall.mockResolvedValue(false), 'call_taken'],
    ['the agent version is gone', () => h.loadJobSkill.mockResolvedValue(null), 'agent_not_found'],
  ])('releases the job it made when %s', async (_name, arrange, error) => {
    arrange()
    expect(await answer.execute(ctx())).toEqual({ kind: 'next', port: 'failed', output: { error } })
    expect(h.cancelJob).toHaveBeenCalledWith('job1', 'workflow:wf-1', expect.any(String), NOW)
    expect(h.query).toHaveBeenCalledWith(expect.stringContaining("SET status = 'stopped'"), ['job1', NOW])
  })

  it('resumes by call.place’s exits', async () => {
    h.resume.mockReturnValue({ kind: 'next', port: 'answered' })
    const event = { kind: 'call.ended', data: { callId: CALL, answered: true } }
    expect(await answer.resume!(ctx(), event as any)).toEqual({ kind: 'next', port: 'answered' })
    expect(h.resume).toHaveBeenCalledWith(expect.anything(), event)
  })
})

describe('callNumberMatches', () => {
  it('matches any number when empty, else the last ten digits', () => {
    expect(callNumberMatches('', '+911400000000')).toBe(true)
    expect(callNumberMatches(undefined, '')).toBe(true)
    expect(callNumberMatches('01400000000', '+91 1400 000 000')).toBe(true)
    expect(callNumberMatches('+911400000000', '+911400000001')).toBe(false)
    expect(callNumberMatches('+911400000000', '')).toBe(false)
  })
})

describe('startCallTriggeredRuns', () => {
  const wf = (id: string, number = '') => ({ id, graph: { nodes: [{ id: 't', type: 'trigger.call', config: { number } }] } })
  const contact = { id: 'c1', phone: '+919800000001' } as any
  const data = { callId: CALL }

  it('starts each workflow whose number matches, oldest first, until one binds the call', async () => {
    let bound = false
    h.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM workflows w')) return { rows: [wf('w-other', '+919999999999'), wf('w-1'), wf('w-2')] }
      return { rows: bound ? [{ '?column?': 1 }] : [] }
    })
    h.startRun.mockImplementation(async () => {
      bound = true
      return { run: { id: 'r1' } }
    })
    expect(await startCallTriggeredRuns(contact, data, '+911400000000')).toBe(1)
    expect(h.startRun).toHaveBeenCalledTimes(1)
    expect(h.startRun).toHaveBeenCalledWith({ workflowId: 'w-1', startNodeId: 't', subject: { type: 'contact', id: 'c1' }, source: 'event', sourceRef: `call:${CALL}`, triggerData: data })
  })

  it('tries the next workflow when one does not bind, and never throws', async () => {
    h.query.mockImplementation(async (sql: string) => (sql.includes('FROM workflows w') ? { rows: [wf('w-1'), wf('w-2')] } : { rows: [] }))
    h.startRun.mockResolvedValueOnce({ error: 'not_active' }).mockResolvedValueOnce({ run: { id: 'r2' } })
    expect(await startCallTriggeredRuns(contact, data, '')).toBe(1)
    expect(h.startRun).toHaveBeenCalledTimes(2)
    h.query.mockRejectedValue(new Error('db down'))
    expect(await startCallTriggeredRuns(contact, data, '')).toBe(0)
  })
})
