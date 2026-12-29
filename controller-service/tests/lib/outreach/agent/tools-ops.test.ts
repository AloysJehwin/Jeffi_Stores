import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ ticket: vi.fn(), notify: vi.fn(), query: vi.fn(), transition: vi.fn(), scheduleTask: vi.fn(), cancelTasks: vi.fn(), handOff: vi.fn(), agentCallQuota: vi.fn(), taskQuota: vi.fn(), bookedCallAt: vi.fn(), droppedCallAt: vi.fn(), callbackOn: vi.fn(), cancelJobTasks: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({
  emitWorkflowEvent: vi.fn(async () => ({ resumed: 0 })),
  emitSiteEvent: vi.fn(async () => ({ resumed: 0 })),
  findWaitingContactByPhone: vi.fn(async () => null),
  advanceRun: vi.fn(async () => null),
  runDueWorkflows: vi.fn(async () => ({ listStarted: 0, resumed: 0, timedOut: 0, failed: 0 })),
  startEventTriggeredRuns: vi.fn(async () => ({ workflows: 0, candidates: 0, started: 0, skipped: 0 })),
}))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/session', () => ({ knownBrief: vi.fn(), readVoiceSettings: vi.fn() }))
vi.mock('@controller/lib/outreach/build', () => ({ OutreachBuildError: class extends Error {} }))
vi.mock('@controller/lib/outreach/state', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/state')>()), transition: h.transition }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/runs', () => ({ scheduleTask: h.scheduleTask, cancelTasks: h.cancelTasks, cancelJobTasks: h.cancelJobTasks, bookedCallAt: h.bookedCallAt, droppedCallAt: h.droppedCallAt, callbackOn: h.callbackOn, handOff: h.handOff, pendingTaskCount: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/guards', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/agent/guards')>()), agentCallQuota: h.agentCallQuota, taskQuota: h.taskQuota }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: vi.fn(), loadJobSkill: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({ resolveRefs: vi.fn() }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: vi.fn() }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: h.notify }))
vi.mock('@controller/lib/outreach/owners/state', () => ({ raiseOwnerTicket: h.ticket }))

import { setOutcome } from '@controller/lib/outreach/agent/tools/jobs'
import { askTeam, handOff, optOut, placeCall, scheduleCallback, scheduleFollowUp } from '@controller/lib/outreach/agent/tools/ops'
import { endCall, switchLanguage } from '@controller/lib/outreach/agent/tools/voice'
import { HARD_LIMITS } from '@controller/lib/outreach/agent/limits'
import { LINES, shopperBye } from '@controller/lib/outreach/prompt'
import { InvalidTransitionError } from '@controller/lib/outreach/state'

// 11:30 IST
const NOW = new Date('2026-11-27T06:00:00Z')
const ctx = (o: Record<string, unknown> = {}, contact: Record<string, unknown> = {}) =>
  ({
    channel: 'whatsapp', actor: 'outreach:agent',
    contact: { id: 'k1', phone: '+919876543210', status: 'interested', attempts: 1, dnd_status: 'clear', ...contact },
    call: null, run: { id: 'r1' }, language: 'en', now: NOW, limits: HARD_LIMITS, scriptVersion: 'x', ...o,
  }) as any
const voice = (contact: Record<string, unknown> = {}) => ctx({ channel: 'voice', actor: 'voice', call: { id: 'c1', transcript: [] } }, contact)
// A question as they asked it on the call: voice-service sends their latest words with the tool.
const ask = (c: any, question: string, words = question) => askTeam.run({ ...c, heard: `hello | ${words}` }, { question, their_words: words })
const events = () => h.query.mock.calls.filter(c => String(c[0]).startsWith('INSERT INTO outreach_events')).map(c => ({ kind: c[1][2], callId: c[1][1], data: JSON.parse(c[1][3]) }))

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [], rowCount: 1 })
  h.transition.mockResolvedValue({})
  h.agentCallQuota.mockResolvedValue(null)
  h.taskQuota.mockResolvedValue(null)
  h.bookedCallAt.mockResolvedValue(null)
  h.droppedCallAt.mockResolvedValue(null)
  h.callbackOn.mockResolvedValue(null)
  h.cancelJobTasks.mockResolvedValue(0)
})

describe('optOut / handOff', () => {
  it('whatsapp optOut applies the opt-out with source whatsapp, touches no call row, sends nothing itself', async () => {
    const r = await optOut.run(ctx(), {})
    expect(r).toEqual({ ok: true, data: { optedOut: true } })
    expect(h.transition.mock.calls[0][1]).toBe('opted_out')
    expect(h.transition.mock.calls[0][2]).toMatchObject({ data: { source: 'whatsapp' }, callId: null })
    const ins = h.query.mock.calls.find(c => String(c[0]).startsWith('INSERT INTO outreach_suppressions'))!
    expect(ins[1]).toEqual(['+919876543210', 'whatsapp_stop', 'whatsapp'])
    expect(h.query.mock.calls.some(c => String(c[0]).startsWith('UPDATE outreach_calls'))).toBe(false)
  })

  it('voice optOut keeps the legacy reply', async () => {
    expect(await optOut.run(voice(), {})).toEqual({ ok: true, say: LINES.en.optedOut, end: true })
    expect(h.query.mock.calls.some(c => String(c[0]).startsWith('UPDATE outreach_calls SET outcome'))).toBe(true)
  })

  it('handOff stops the agent through runs.handOff and ends a call', async () => {
    const r = await handOff.run(ctx(), { reason: 'asks about price' })
    expect(h.handOff).toHaveBeenCalledWith({ contactId: 'k1', reason: 'asks about price', channel: 'whatsapp', actor: 'outreach:agent', now: NOW })
    expect(r).toMatchObject({ ok: true, end: true })
    expect(r.say).toBeUndefined()
    expect(h.notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'outreach_handoff', message: 'asks about price', link: '/workflows/contacts/k1' }))
  })

  it('a hand-off on a call says so before it hangs up, and rings the team once', async () => {
    for (const why of ['asked_for_person', 'upset', 'other'] as const) {
      expect(await handOff.run(voice(), { reason: 'wants a person', why }), why).toEqual({ ok: true, say: LINES.en.handedOff, end: true, data: { handedOff: true } })
    }
    expect(h.notify.mock.calls[0][0]).toMatchObject({ type: 'outreach_handoff', entityId: 'k1', link: '/outreach/calls/c1' })
  })

  it('a hand-off on a call must say why: without it nothing happens and the call goes on', async () => {
    const r = await handOff.run(voice(), { reason: 'asks about price' })
    expect(r).toEqual({ ok: false, error: expect.stringContaining('asked_for_person, upset, question, other') })
    expect(h.handOff).not.toHaveBeenCalled()
  })

  it("a workflow's own hand-off step rings nobody here", async () => {
    await handOff.run(ctx({ actor: 'workflow:r1' }), { reason: 'x', why: 'other' })
    expect(h.handOff).toHaveBeenCalled()
    expect(h.notify).not.toHaveBeenCalled()
  })
})

describe('askTeam', () => {
  it('keeps the question for the team and leaves the call running: nothing said for the agent, no hang-up', async () => {
    const r = await ask(voice({ business_name: 'Ravi Stores' }), 'What does it cost after the trial?', 'After the free days how much is it')
    expect(r).toEqual({ ok: true, data: { recorded: true, next: expect.stringContaining('do not end the call') } })
    expect(events()).toEqual([{ kind: 'team_question', callId: 'c1', data: { question: 'What does it cost after the trial?', words: 'After the free days how much is it', channel: 'voice', runId: 'r1' } }])
    expect(h.notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'outreach_question', title: 'Question on a call: Ravi Stores', message: 'What does it cost after the trial? Their words: "After the free days how much is it". They are waiting for our answer.', link: '/workflows/contacts/k1' }))
    expect(h.handOff).not.toHaveBeenCalled()
  })

  it('names someone we only have a number for by the masked number', async () => {
    await ask(voice({ business_name: '+919876543210' }), 'What does it cost?')
    expect(h.notify.mock.calls[0][0].title).toBe('Question on a call: ••••3210')
  })

  it('rings once per question, not once per contact', async () => {
    for (const question of ['What does it cost?', 'what does it cost?', 'Is there EMI?']) await ask(voice(), question, 'how much')
    const ids = h.notify.mock.calls.map(c => c[0].entityId)
    expect(ids[0]).toBe(ids[1])
    expect(ids[2]).not.toBe(ids[0])
  })

  it('takes a price sent to handOff as a question, so an older script cannot end the call with it', async () => {
    const r = await handOff.run(voice(), { reason: 'asks about price', why: 'question' })
    expect(r.end).toBeUndefined()
    expect(r.say).toBeUndefined()
    expect(events()[0]).toMatchObject({ kind: 'team_question', data: { question: 'asks about price' } })
    expect(h.handOff).not.toHaveBeenCalled()
  })

  it('goes to the inbox for a store owner, and a failing bell never fails the call', async () => {
    h.ticket.mockResolvedValue({ conversationId: 'conv-1', status: 'open' })
    await ask(voice({ kind: 'owner', owner_id: 'o1', tenant_id: 't1', owner_name: 'Asha' }), 'Can I get a refund?')
    expect(h.ticket).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'o1', summary: 'Asked on a call: Can I get a refund? Their words: "Can I get a refund?".' }))
    expect(h.notify).not.toHaveBeenCalled()
    h.notify.mockRejectedValueOnce(new Error('db down'))
    expect(await ask(voice(), 'Price?')).toMatchObject({ ok: true })
  })

  it('passes on only a question they asked: words nobody said reach no team, words from the stored call do', async () => {
    // They asked whether the site can have two languages; the model told the team about prices after the trial.
    const made = await askTeam.run({ ...voice(), heard: 'can the site have both tamil and english' }, { question: 'Price after the trial?', their_words: 'what is the price after the trial' })
    expect(made).toMatchObject({ ok: false, error: 'not_their_words', data: { next: expect.stringContaining('only a question they really asked') } })
    await expect(askTeam.run({ ...voice(), heard: 'what is the price after the trial' }, { question: 'Price after the trial?', their_words: 'what is the price after the trial' })).resolves.toMatchObject({ ok: true })
    const stored = ctx({ channel: 'voice', actor: 'voice', call: { id: 'c1', transcript: [{ role: 'user', text: 'Can the site have both Tamil and English?' }, { role: 'agent', text: 'Good question.' }] } })
    expect(await askTeam.run(stored, { question: 'Two languages on the site?', their_words: 'can the site have both Tamil and English' })).toMatchObject({ ok: true })
    expect(h.notify).toHaveBeenCalledTimes(2)
    expect(askTeam.inputSchema.required).toEqual(['question', 'their_words'])
    expect(askTeam.description).toContain('whenever you say you will ask our team, call this in that same reply')
  })

  it('is told apart from handOff in what the model reads on a call', () => {
    expect(handOff.voice!.description).toContain('use askTeam')
    expect(askTeam.description).toContain('The call goes on')
    expect(askTeam.channels).toEqual(['voice'])
  })
})

describe('handOff for a store owner', () => {
  const OWNER = { kind: 'owner', owner_id: 'o1', tenant_id: 't1', owner_name: 'Asha' }

  it("also raises the owner's support conversation, so staff see it where they answer owners", async () => {
    h.ticket.mockResolvedValue({ conversationId: 'conv-1', status: 'open' })
    const r = await handOff.run(ctx({}, OWNER), { reason: 'wants a refund' })
    expect(h.handOff).toHaveBeenCalled()
    expect(h.ticket).toHaveBeenCalledWith({ ownerId: 'o1', tenantId: 't1', phone: '+919876543210', name: 'Asha', summary: 'Handed off by the outreach agent: wants a refund' })
    expect(r).toMatchObject({ ok: true, end: true })
  })

  it('still hands off when the inbox write fails, and never touches the inbox for another contact', async () => {
    h.ticket.mockRejectedValue(new Error('db down'))
    expect(await handOff.run(ctx({}, OWNER), { reason: 'x' })).toMatchObject({ ok: true, end: true })
    h.ticket.mockClear()
    await handOff.run(ctx(), { reason: 'asks about price' })
    await handOff.run(ctx({}, { kind: 'owner', owner_id: null, tenant_id: null }), { reason: 'x' })
    expect(h.ticket).not.toHaveBeenCalled()
  })
})

describe('scheduleCallback', () => {
  it('an engaged contact: quotas, then an agent task of kind call, same spoken line, ends the call', async () => {
    const r = await scheduleCallback.run(voice(), { when: '2026-11-27T17:00:00+05:30' })
    expect(h.agentCallQuota).toHaveBeenCalledWith('k1', HARD_LIMITS, NOW)
    expect(h.taskQuota).toHaveBeenCalledWith('k1', HARD_LIMITS)
    expect(h.scheduleTask).toHaveBeenCalledWith({ runId: 'r1', contactId: 'k1', kind: 'call', dueAt: new Date('2026-11-27T11:30:00Z'), reason: 'callback', createdBy: 'voice' })
    expect(r).toMatchObject({ ok: true, end: true })
    expect(typeof r.say).toBe('string')
    expect(h.transition).not.toHaveBeenCalled()
  })

  it('another time replaces the one booked before, so they are not rung twice', async () => {
    for (const when of ['2026-11-27T17:00:00+05:30', '2026-11-27T18:00:00+05:30']) await scheduleCallback.run(voice(), { when })
    expect(h.cancelTasks.mock.calls).toEqual([['k1', 'rebooked', 'call'], ['k1', 'rebooked', 'call']])
    expect(h.cancelTasks.mock.invocationCallOrder[1]).toBeLessThan(h.scheduleTask.mock.invocationCallOrder[1])
    h.cancelTasks.mockClear()
    await scheduleCallback.run(voice(), { when: 'soonish' })
    expect(h.cancelTasks).not.toHaveBeenCalled()
  })

  it('books a test number for the hour it asked, even outside calling hours', async () => {
    h.query.mockImplementation(async (sql: string) => (String(sql).startsWith('SELECT') && String(sql).includes('outreach_program_state') ? { rows: [{ test_numbers: ['+919876543210'] }] } : { rows: [], rowCount: 1 }))
    await scheduleCallback.run(voice(), { when: '2026-11-27T22:30:00+05:30' })
    expect(h.scheduleTask.mock.calls[0][0].dueAt.toISOString()).toBe('2026-11-27T17:00:00.000Z')
  })

  it('an engaged contact over a quota or without a run is refused', async () => {
    h.agentCallQuota.mockResolvedValueOnce('call_limit')
    expect(await scheduleCallback.run(voice(), { when: '2026-11-27T17:00:00+05:30' })).toMatchObject({ ok: false, error: 'call_limit', say: LINES.en.callbackCapped, end: true })
    h.taskQuota.mockResolvedValueOnce('task_limit')
    expect(await scheduleCallback.run(ctx(), { when: '2026-11-27T17:00:00+05:30' })).toMatchObject({ ok: false, error: 'task_limit' })
    expect(await scheduleCallback.run(ctx({ run: null }), { when: '2026-11-27T17:00:00+05:30' })).toEqual({ ok: false, error: 'no_run' })
    expect(await scheduleCallback.run(ctx(), { when: 'soonish' })).toMatchObject({ ok: false, error: 'bad_time' })
    expect(h.scheduleTask).not.toHaveBeenCalled()
  })

  it('a contact not yet engaged keeps the dialler path, capped by the skill limit', async () => {
    const lowered = { ...HARD_LIMITS, maxCallAttempts: 1 }
    expect(await scheduleCallback.run({ ...voice({ status: 'calling' }), limits: lowered }, { when: '2026-11-27T17:00:00+05:30' })).toMatchObject({ ok: false, say: LINES.en.callbackCapped, end: true })
    expect(h.transition.mock.calls[0][1]).toBe('failed')
    h.transition.mockClear()
    const r = await scheduleCallback.run(voice({ status: 'calling' }), { when: '2026-11-27T17:00:00+05:30' })
    expect(r).toMatchObject({ ok: true, end: true })
    expect(h.transition.mock.calls[0][1]).toBe('callback')
    expect(h.scheduleTask).not.toHaveBeenCalled()
  })
})

describe('scheduleCallback in a workflow job and on a refused move', () => {
  const wfJob = { id: 'j1', source_ref: 'workflow:r1:n:3', status: 'active' }
  const closed = { status: 'completed', ended_at: '2026-11-27T05:59:00.000Z' }
  const when = '2026-11-27T17:00:00+05:30'
  /** A call its workflow waits for names the run; one placed for a job handed to an agent does not (plain `voice()`). */
  const stepCall = (contact: Record<string, unknown> = {}, job: Record<string, unknown> = {}) => ({ ...voice(contact), call: { id: 'c1', transcript: [], workflow_run_id: 'r1' }, job: { ...wfJob, ...job } })
  const five = new Date('2026-11-27T11:30:00Z')
  const callMarks = () => h.query.mock.calls.filter(c => String(c[0]).startsWith('UPDATE outreach_calls')).map(c => c[1])
  const teamHasIt = { ok: true, data: { recorded: true, next: expect.stringContaining('get back to them') } }

  it("a workflow's call only records the time on it: no task, no dialler retry, no state move", async () => {
    const r = await scheduleCallback.run(stepCall({ status: 'new' }), { when })
    expect(r).toMatchObject({ ok: true, end: true, detail: { callbackAt: '2026-11-27T11:30:00.000Z' } })
    const upd = h.query.mock.calls.find(c => String(c[0]).startsWith('UPDATE outreach_calls'))!
    expect(upd[1][0]).toBe('c1')
    expect(h.scheduleTask).not.toHaveBeenCalled()
    expect(h.transition).not.toHaveBeenCalled()
    expect(h.agentCallQuota).not.toHaveBeenCalled()
  })

  it('asked for after the outcome was set it replaces the outcome; an open job is left to the workflow', async () => {
    const outcomes = () => h.query.mock.calls.filter(c => String(c[0]).startsWith('UPDATE outreach_jobs')).map(c => c[1].slice(0, 2))
    const exits = (...o: string[]) => ({ ...closed, context: { agent: { outcomes: o } } })
    await scheduleCallback.run(stepCall({ status: 'new' }), { when })
    expect(outcomes()).toEqual([])
    expect(await scheduleCallback.run(stepCall({ status: 'new' }, { ...closed, outcome: 'interested' }), { when })).toMatchObject({ ok: true, end: true })
    await scheduleCallback.run(stepCall({}, exits('yes', 'later')), { when })
    expect(outcomes()).toEqual([['j1', 'callback'], ['j1', 'callback']])
    // A call with no exit for a call back keeps what they settled.
    await scheduleCallback.run(stepCall({}, exits('confirmed', 'cancelled')), { when })
    expect(outcomes()).toHaveLength(2)
    // Recorded in the same breath: the job was still open when this turn began.
    h.query.mockImplementation(async (sql: string) => ({ rows: String(sql).startsWith('SELECT * FROM outreach_jobs') ? [{ ...wfJob, ...closed, outcome: 'interested' }] : [], rowCount: 1 }))
    expect(await scheduleCallback.run(stepCall(), { when })).toMatchObject({ ok: true, end: true })
    expect(outcomes().slice(2)).toEqual([['j1', 'callback']])
  })

  it('no workflow waits for the call of a job handed to an agent: that agent rings them again, a new lead too', async () => {
    for (const status of ['interested', 'new']) expect(await scheduleCallback.run({ ...voice({ status }), job: wfJob }, { when }), status).toMatchObject({ ok: true, end: true })
    expect(h.scheduleTask).toHaveBeenCalledTimes(2)
    expect(h.scheduleTask).toHaveBeenLastCalledWith(expect.objectContaining({ runId: 'r1', kind: 'call', dueAt: new Date('2026-11-27T11:30:00Z'), reason: 'callback' }))
    expect(h.transition).not.toHaveBeenCalled()
    // The promise shows on the call, as it does on a step's.
    expect(callMarks()).toEqual([['c1', 'callback', five], ['c1', 'callback', five]])
  })

  it('that agent books the call on WhatsApp too, where no call says whose job it is', async () => {
    expect(await scheduleCallback.run(ctx({ job: wfJob }), { when })).toMatchObject({ ok: true, end: true })
    expect(h.scheduleTask).toHaveBeenCalledWith(expect.objectContaining({ runId: 'r1', kind: 'call', dueAt: five }))
  })

  it("a workflow's test number is booked for the time they said, at any hour", async () => {
    const late = { when: '2026-11-27T22:30:00+05:30' }
    await scheduleCallback.run({ ...voice(), job: wfJob }, late)
    await scheduleCallback.run({ ...voice(), job: wfJob, unlimited: true }, late)
    expect(h.scheduleTask.mock.calls.map(c => c[0].dueAt.toISOString())).toEqual(['2026-11-28T04:30:00.000Z', '2026-11-27T17:00:00.000Z'])
  })

  it('an outcome recorded in the same breath closes the job: the team is told of the call, once', async () => {
    h.query.mockImplementation(async (sql: string) => ({ rows: String(sql).startsWith('SELECT * FROM outreach_jobs') ? [{ ...wfJob, ...closed }] : [], rowCount: 1 }))
    const both = () => scheduleCallback.run({ ...voice(), job: wfJob }, { when })
    // Booked after the outcome closed the job, so nobody else has dropped it.
    h.cancelJobTasks.mockResolvedValueOnce(1)
    expect(await both()).toEqual(teamHasIt)
    expect(events()).toEqual([{ kind: 'team_question', callId: 'c1', data: expect.objectContaining({ question: expect.stringMatching(/^They want a call back: .*5:00/) }) }])
    // Dropped by the outcome, which tells them.
    expect(await both()).toEqual(teamHasIt)
    expect(events()).toHaveLength(1)
    expect(callMarks()).toEqual([])
  })

  it('goes to the team when no agent will ring them again: the job is closed, or a person took over', async () => {
    const handed = { handoff_at: NOW.toISOString() }
    const cases: Record<string, any> = {
      'a closed job': { ...voice({ status: 'queued' }), job: { id: 'j2', source_ref: null, ...closed } },
      'a closed job handed to an agent': { ...voice(), job: { ...wfJob, ...closed } },
      'a job the team cancelled': { ...voice(), job: { id: 'j2', source_ref: null, ...closed, status: 'cancelled' } },
      "a workflow's call after its run was stopped": stepCall({}, { ...closed, status: 'cancelled' }),
      "a workflow's call after a hand-off": stepCall(handed, { status: 'handed_off' }),
      'a lead after a hand-off': voice(handed),
    }
    for (const [name, c] of Object.entries(cases)) {
      h.query.mockClear()
      expect(await scheduleCallback.run(c, { when }), name).toEqual({ ok: true, data: { recorded: true, next: expect.stringContaining('get back to them') } })
      expect(events(), name).toEqual([{ kind: 'team_question', callId: 'c1', data: expect.objectContaining({ question: expect.stringMatching(/27 November.*5:00/) }) }])
    }
    expect(h.scheduleTask).not.toHaveBeenCalled()
    expect(h.transition).not.toHaveBeenCalled()
  })

  it("a step's job with no call to record it on, or a time it cannot read, answers not ok", async () => {
    // Its call names the run, though they write to us by now.
    h.query.mockImplementation(async (sql: string) => ({ rows: String(sql).includes('workflow_run_id IS NOT NULL') ? [{}] : [], rowCount: 1 }))
    expect(await scheduleCallback.run(ctx({ job: wfJob }), { when })).toEqual({ ok: false, error: 'no_call' })
    expect(await scheduleCallback.run(stepCall(), { when: 'soonish' })).toMatchObject({ ok: false, error: 'bad_time' })
    expect(h.scheduleTask).not.toHaveBeenCalled()
  })

  it('a job outside a workflow gets its call as a task as well, and the promise shows on the call', async () => {
    await scheduleCallback.run({ ...voice(), job: { id: 'j2', source_ref: null } }, { when })
    expect(h.scheduleTask).toHaveBeenCalled()
    expect(callMarks()).toEqual([['c1', 'callback', five]])
  })

  it('never answers ok after the state machine refuses the move', async () => {
    h.transition.mockRejectedValueOnce(new InvalidTransitionError('published' as any, 'callback'))
    h.query.mockImplementation(async (sql: string) => (String(sql).startsWith('SELECT status') ? { rows: [{ status: 'published' }] } : { rows: [], rowCount: 1 }))
    const r = await scheduleCallback.run(voice({ status: 'new' }), { when })
    expect(r).toMatchObject({ ok: false, error: 'not_allowed' })
    expect(h.query.mock.calls.some(c => String(c[0]).startsWith('UPDATE outreach_calls'))).toBe(false)
  })

  it('a contact already in callback only gets the new time', async () => {
    h.transition.mockRejectedValueOnce(new InvalidTransitionError('callback' as any, 'callback'))
    h.query.mockImplementation(async (sql: string) => (String(sql).startsWith('SELECT status') ? { rows: [{ status: 'callback' }] } : { rows: [], rowCount: 1 }))
    const r = await scheduleCallback.run(voice({ status: 'callback' }), { when })
    expect(r).toMatchObject({ ok: true, end: true })
    expect(h.query.mock.calls.some(c => String(c[0]).startsWith('UPDATE outreach_contacts SET next_attempt_at'))).toBe(true)
  })
})

// They speak over the goodbye, and the call goes on after setOutcome has closed its job.
describe('setOutcome on a call that goes on after its outcome', () => {
  const closed = (o: Record<string, unknown> = {}) => ({ id: 'j1', contact_id: 'k1', status: 'completed', outcome: 'interested', context: { agent: { outcomes: ['interested', 'callback'] } }, ...o })
  const bye = { say: shopperBye('en'), end: true }

  it('the same outcome again says goodbye and ends the call, and writes nothing', async () => {
    expect(await setOutcome.run({ ...voice(), job: closed() }, { outcome: 'interested' })).toEqual({ ok: true, ...bye, data: { outcome: 'interested' } })
    expect(h.query).not.toHaveBeenCalled()
  })

  it('another outcome replaces the first and ends the call', async () => {
    h.query.mockImplementation(async (sql: string) => ({ rows: String(sql).startsWith('UPDATE outreach_jobs SET outcome') ? [closed({ outcome: 'callback' })] : [], rowCount: 1 }))
    expect(await setOutcome.run({ ...voice(), job: closed() }, { outcome: 'callback' })).toEqual({ ok: true, ...bye, data: { outcome: 'callback' } })
    expect(events()).toEqual([{ kind: 'job_outcome', callId: null, data: { jobId: 'j1', outcome: 'callback' } }])
    expect(h.query.mock.calls.find(c => String(c[0]).startsWith('UPDATE outreach_calls'))![1]).toEqual(['c1', 'callback'])
  })

  it('a job the team cancelled still lets the call end; off a call a closed job stays refused', async () => {
    expect(await setOutcome.run({ ...voice(), job: closed({ status: 'cancelled', outcome: null }) }, { outcome: 'callback' })).toEqual({ ok: false, error: 'job_closed', ...bye })
    expect(await setOutcome.run(ctx({ job: closed() }), { outcome: 'callback' })).toEqual({ ok: false, error: 'job_closed' })
    expect(await setOutcome.run(ctx({ job: closed() }), { outcome: 'interested' })).toEqual({ ok: true, data: { outcome: 'interested' } })
  })
})

describe('setOutcome when the agent has promised them a call', () => {
  const at = new Date('2026-11-27T11:30:00Z')
  const OUTCOMES = ['interested', 'link_sent', 'callback', 'not_now', 'unreachable', 'not_interested']
  const open = { id: 'j1', contact_id: 'k1', status: 'active', outcome: null, source_ref: 'workflow:r1:n:3', ended_at: null, context: { agent: { outcomes: OUTCOMES } } }
  const bye = { say: shopperBye('en'), end: true }
  const closes = () => h.query.mock.calls.filter(c => String(c[0]).startsWith('UPDATE outreach_jobs SET status')).map(c => c[1].slice(1, 3))

  beforeEach(() => {
    h.query.mockImplementation(async (sql: string, p: unknown[] = []) => ({ rows: String(sql).startsWith('UPDATE outreach_jobs SET status') ? [{ ...open, status: 'completed', outcome: p[2] }] : [], rowCount: 1 }))
  })

  it('an outcome that settles nothing leaves the job open for that call, and still says goodbye', async () => {
    h.bookedCallAt.mockResolvedValue(at)
    for (const outcome of ['callback', 'not_now', 'unreachable']) {
      const r = await setOutcome.run({ ...voice(), job: open }, { outcome, note: 'ring at five' })
      expect(r, outcome).toEqual({ ok: true, ...bye, data: { outcome, open: true, callAt: at.toISOString(), next: expect.stringContaining('the job stays open') } })
    }
    expect(h.bookedCallAt).toHaveBeenLastCalledWith(['j1'])
    expect(closes()).toEqual([])
    expect(h.query.mock.calls.find(c => String(c[0]).startsWith('UPDATE outreach_calls'))![1]).toEqual(['c1', 'ring at five'])
    expect(events()).toEqual([])
  })

  it("closes the job when no call is booked, and always on a workflow step's call: that step rings again by itself", async () => {
    await setOutcome.run({ ...voice(), job: open }, { outcome: 'callback' })
    h.bookedCallAt.mockResolvedValue(at)
    await setOutcome.run({ ...voice(), call: { id: 'c1', transcript: [], workflow_run_id: 'r1' }, job: open }, { outcome: 'callback' })
    expect(closes()).toEqual([['completed', 'callback'], ['completed', 'callback']])
    expect(h.bookedCallAt).toHaveBeenCalledTimes(1)
  })

  it('any other outcome drops the call with the job, so the team is told to ring; after a no, nobody rings', async () => {
    h.bookedCallAt.mockResolvedValue(at)
    h.droppedCallAt.mockResolvedValue(at)
    expect(await setOutcome.run({ ...voice(), job: open }, { outcome: 'interested' })).toEqual({ ok: true, ...bye, data: { outcome: 'interested' } })
    const asked = () => events().filter(e => e.kind === 'team_question')
    expect(asked()).toEqual([{ kind: 'team_question', callId: 'c1', data: expect.objectContaining({ question: expect.stringMatching(/^They want a call back: .*5:00/) }) }])
    expect(h.notify).toHaveBeenCalledTimes(1)
    await setOutcome.run({ ...voice(), job: open }, { outcome: 'not_interested' })
    expect(asked()).toHaveLength(1)
    expect(closes()).toEqual([['completed', 'interested'], ['completed', 'not_interested']])
  })

  it("on a step's call too, when the outcome sends its workflow another way than ringing again: the team hears of it once", async () => {
    h.callbackOn.mockResolvedValue(at)
    let job: Record<string, unknown> = open
    h.query.mockImplementation(async (sql: string, p: unknown[] = []) => {
      const outcome = String(sql).startsWith('UPDATE outreach_jobs SET status') ? !job.ended_at && p[2] : String(sql).startsWith('UPDATE outreach_jobs SET outcome') && p[1]
      return { rows: outcome ? [{ ...open, status: 'completed', outcome }] : [], rowCount: 1 }
    })
    const asked = () => events().filter(e => e.kind === 'team_question')
    /** The agent records `outcome`; with `before`, on a call that went on after that one. */
    const record = (outcome: string, before?: string) => {
      job = before ? { ...open, status: 'completed', outcome: before, ended_at: NOW.toISOString() } : open
      return setOutcome.run({ ...voice(), call: { id: 'c1', transcript: [], workflow_run_id: 'r1' }, job }, { outcome })
    }
    for (const outcome of ['callback', 'unreachable', 'not_interested']) await record(outcome)
    expect(asked()).toEqual([])
    expect(await record('interested')).toEqual({ ok: true, ...bye, data: { outcome: 'interested' } })
    expect(asked()).toEqual([{ kind: 'team_question', callId: 'c1', data: expect.objectContaining({ question: expect.stringMatching(/^They want a call back: .*5:00/) }) }])
    expect(h.callbackOn).toHaveBeenLastCalledWith('c1', NOW)
    await record('link_sent', 'interested')
    expect(asked()).toHaveLength(1)
    await record('link_sent', 'callback')
    expect(asked()).toHaveLength(2)
    expect(h.droppedCallAt).not.toHaveBeenCalled()
  })
})

describe('placeCall', () => {
  it('schedules a call task due at the next window time', async () => {
    const r = await placeCall.run(ctx(), {})
    expect(h.scheduleTask).toHaveBeenCalledWith({ runId: 'r1', contactId: 'k1', kind: 'call', dueAt: NOW, reason: 'requested', createdBy: 'outreach:agent' })
    expect(r).toMatchObject({ ok: true, data: { callAt: NOW.toISOString() } })
    // 22:00 IST: held for 10:00 next day
    await placeCall.run(ctx({ now: new Date('2026-11-27T16:30:00Z') }), {})
    expect(h.scheduleTask.mock.calls[1][0].dueAt.toISOString()).toBe('2026-11-28T04:30:00.000Z')
  })

  it('calls a test number now, even outside calling hours', async () => {
    h.query.mockImplementation(async (sql: string) => (String(sql).startsWith('SELECT') && String(sql).includes('outreach_program_state') ? { rows: [{ test_numbers: ['+919876543210'] }] } : { rows: [], rowCount: 1 }))
    const late = new Date('2026-11-27T16:30:00Z')
    await placeCall.run(ctx({ now: late }), {})
    expect(h.scheduleTask.mock.calls[0][0].dueAt).toEqual(late)
  })

  it('refuses a contact that is not engaged, DND on any contact of the number, or over a quota', async () => {
    expect(await placeCall.run(ctx({}, { status: 'calling' }), {})).toMatchObject({ ok: false, error: 'not_engaged' })
    expect(await placeCall.run(ctx({}, { dnd_status: 'dnd' }), {})).toMatchObject({ ok: false, error: 'dnd' })
    h.agentCallQuota.mockResolvedValueOnce('call_limit')
    expect(await placeCall.run(ctx(), {})).toMatchObject({ ok: false, error: 'call_limit' })
    h.query.mockImplementation(async (sql: string) => ({ rows: String(sql).includes("dnd_status = 'dnd'") ? [{}] : [], rowCount: 1 }))
    expect(await placeCall.run(ctx(), {})).toMatchObject({ ok: false, error: 'dnd' })
    expect(h.scheduleTask).not.toHaveBeenCalled()
  })
})

describe('scheduleFollowUp', () => {
  it('needs exactly one of when / in_hours', () => {
    expect(scheduleFollowUp.args.safeParse({ instruction: 'x' }).success).toBe(false)
    expect(scheduleFollowUp.args.safeParse({ instruction: 'x', in_hours: 2, when: '2026-11-28T10:00:00Z' }).success).toBe(false)
    expect(scheduleFollowUp.args.safeParse({ instruction: 'x', in_hours: 0.1 }).success).toBe(false)
    expect(scheduleFollowUp.args.safeParse({ instruction: 'x', in_hours: 2 }).success).toBe(true)
  })

  it('schedules a whatsapp_turn with the instruction, clamped to the minimum lead', async () => {
    const r = await scheduleFollowUp.run(ctx(), { in_hours: 0.25, instruction: 'ask if the preview looked good', reason: 'nudge' })
    expect(h.scheduleTask).toHaveBeenCalledWith({
      runId: 'r1', contactId: 'k1', kind: 'whatsapp_turn', dueAt: new Date(NOW.getTime() + 15 * 60_000), reason: 'nudge', instruction: 'ask if the preview looked good', createdBy: 'outreach:agent',
    })
    expect(r.ok).toBe(true)
    await scheduleFollowUp.run(ctx(), { when: new Date(NOW.getTime() + 60_000).toISOString(), instruction: 'x' })
    expect(h.scheduleTask.mock.calls[1][0].dueAt).toEqual(new Date(NOW.getTime() + 15 * 60_000))
  })

  it('refuses a time beyond 30 days, a full queue, and a missing run', async () => {
    expect(await scheduleFollowUp.run(ctx(), { when: new Date(NOW.getTime() + 40 * 86_400_000).toISOString(), instruction: 'x' })).toMatchObject({ ok: false, error: 'bad_time' })
    h.taskQuota.mockResolvedValueOnce('task_limit')
    expect(await scheduleFollowUp.run(ctx(), { in_hours: 3, instruction: 'x' })).toMatchObject({ ok: false, error: 'task_limit' })
    expect(await scheduleFollowUp.run(ctx({ run: null }), { in_hours: 3, instruction: 'x' })).toMatchObject({ ok: false, error: 'no_run' })
    expect(h.scheduleTask).not.toHaveBeenCalled()
  })
})

describe('endCall / switchLanguage', () => {
  it('endCall ends without a line; busy and other set the call outcome', async () => {
    expect(await endCall.run(voice(), { outcome: 'done' })).toMatchObject({ ok: true, end: true })
    expect(h.query).not.toHaveBeenCalled()
    const r = await endCall.run(voice(), { outcome: 'busy', note: 'in a meeting' })
    expect(r.say).toBeUndefined()
    expect(h.query.mock.calls[0][1]).toEqual(['c1', 'other', 'in a meeting'])
  })

  it('switchLanguage rings back in the new language', async () => {
    expect(await switchLanguage.run(voice(), { language: 'ta' })).toEqual({ ok: true, say: LINES.ta.switching, redialLanguage: 'ta' })
    expect(await switchLanguage.run(voice(), { language: 'fr' })).toMatchObject({ ok: false })
    expect(await switchLanguage.run(voice(), { language: 'en' })).toEqual({ ok: true, detail: { unchanged: true } })
  })
})
