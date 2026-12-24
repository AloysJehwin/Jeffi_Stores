import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => {
  const s = {
    dup: [] as any[],
    last: [] as any[],
    byId: [] as any[],
    byPhone: [] as any[],
    live: [] as any[],
    inserted: true,
    boundAfter: Infinity as number,
    boundReads: 0,
    missedRows: [{ id: 'x' }] as any[],
    callRow: [] as any[],
    claimRows: [{ id: 'x' }] as any[],
    sql: [] as { sql: string; params: unknown[] }[],
  }
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    s.sql.push({ sql, params })
    if (sql.includes('WHERE provider_call_id')) return { rows: s.dup }
    if (sql.includes('FROM outreach_calls oc')) return { rows: s.last }
    if (sql.includes('FROM outreach_contacts WHERE id')) return { rows: s.byId }
    if (sql.includes('FROM outreach_contacts WHERE phone')) return { rows: s.byPhone }
    if (sql.includes('SELECT 1 FROM outreach_calls WHERE contact_id')) return { rows: s.live }
    if (sql.includes('INSERT INTO outreach_calls')) return { rows: s.inserted ? [{ id: params[0] }] : [] }
    if (sql.includes('SELECT workflow_run_id FROM outreach_calls')) return { rows: [{ workflow_run_id: ++s.boundReads >= s.boundAfter ? 'run-1' : null }] }
    if (sql.includes("SET status = 'completed'")) return { rows: s.missedRows }
    if (sql.includes('SELECT contact_id, ended_at, workflow_run_id')) return { rows: s.callRow }
    if (sql.includes('SET workflow_run_id')) return { rows: s.claimRows }
    return { rows: [] }
  })
  return {
    s,
    query,
    recordEvent: vi.fn(async () => {}),
    getProgramState: vi.fn(async () => ({ enabled: true, test_numbers: ['+919800000001'] })),
    mayReach: vi.fn(() => true),
    readVoiceSettings: vi.fn(async () => ({ provider: 'exotel' })),
    upsertRecipient: vi.fn(async (phone: string) => ({ id: 'new-c', phone, kind: 'lead', business_name: phone })),
    emitWorkflowEvent: vi.fn(async () => ({ resumed: 0 })),
    startCallTriggeredRuns: vi.fn(async () => 0),
    createAdminNotification: vi.fn(async () => {}),
  }
})

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: h.recordEvent }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: h.getProgramState }))
vi.mock('@controller/lib/outreach/reach', () => ({ mayReach: h.mayReach }))
vi.mock('@controller/lib/outreach/session', () => ({ readVoiceSettings: h.readVoiceSettings }))
vi.mock('@controller/lib/outreach/workflows/recipient', () => ({ upsertRecipient: h.upsertRecipient }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ maskPhone: (p: string) => (p ? `${String(p).slice(0, 3)}••••${String(p).slice(-4)}` : '') }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ SHOWCASE_PROGRAM: 'showcase-offer' }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ emitWorkflowEvent: h.emitWorkflowEvent }))
vi.mock('@controller/lib/outreach/workflows/nodes/inbound', () => ({ startCallTriggeredRuns: h.startCallTriggeredRuns }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: h.createAdminNotification }))

import { claimInboundCall, handleInboundCall, inboundCallOf, lastOutboundCall, parseInboundRequest } from '@controller/lib/outreach/inbound-calls'
import { LINES } from '@controller/lib/outreach/prompt'

const CALLER = '+919800000001'
const REQ = { provider: 'exotel', providerCallId: 'EX-1', from: CALLER, to: '+911400000000' }
const CONTACT = { id: 'c1', phone: CALLER, kind: 'lead', owner_name: 'Asha', business_name: 'Asha Stores', language: 'en' }
const CALLBACK_WF = '44444444-4444-4444-8444-444444444444'
const NOW = new Date('2026-12-07T10:00:00.000Z')
const lastRow = (callback?: string) => ({
  id: 'out-1', contact_id: 'c1', created_at: '2026-12-06T09:00:00.000Z', status: 'no_answer', outcome: null, answered_at: null,
  workflow_node_id: 'call', run_id: 'run-0', workflow_id: 'wf-0', workflow_name: 'Showcase call',
  graph: { nodes: [{ id: 'call', type: 'call.place', config: callback === undefined ? {} : { callbackWorkflowId: callback } }] },
})

beforeEach(() => {
  vi.clearAllMocks()
  h.getProgramState.mockResolvedValue({ enabled: true, test_numbers: [CALLER] })
  h.readVoiceSettings.mockResolvedValue({ provider: 'exotel' })
  h.emitWorkflowEvent.mockResolvedValue({ resumed: 0 })
  Object.assign(h.s, { dup: [], last: [], byId: [CONTACT], byPhone: [CONTACT], live: [], inserted: true, boundAfter: Infinity, boundReads: 0, missedRows: [{ id: 'x' }], callRow: [], claimRows: [{ id: 'x' }], sql: [] })
})

describe('parseInboundRequest', () => {
  it('takes a known provider, its call id and the caller', () => {
    expect(parseInboundRequest({ provider: ' Twilio ', providerCallId: 'CA-1', from: CALLER })).toEqual({ provider: 'twilio', providerCallId: 'CA-1', from: CALLER, to: '' })
    expect(parseInboundRequest(REQ)).toEqual(REQ)
  })

  it('refuses anything else', () => {
    for (const b of [null, 'x', {}, { ...REQ, provider: 'plivo' }, { ...REQ, providerCallId: ' ' }, { ...REQ, from: 7 }]) expect(parseInboundRequest(b)).toBeNull()
  })
})

describe('lastOutboundCall', () => {
  it('names the call-back workflow the dialling node set', async () => {
    h.s.last = [lastRow(CALLBACK_WF)]
    const r = await lastOutboundCall(CALLER, NOW)
    expect(r).toEqual({ contactId: 'c1', call: expect.objectContaining({ callId: 'out-1', answered: false, runId: 'run-0', nodeId: 'call', workflowName: 'Showcase call', callbackWorkflowId: CALLBACK_WF }) })
    expect(h.s.sql[0].params[1]).toEqual(new Date('2026-11-30T10:00:00.000Z'))
  })

  it('has no call-back workflow when the node names none or a template placeholder', async () => {
    h.s.last = [lastRow()]
    expect((await lastOutboundCall(CALLER, NOW))!.call.callbackWorkflowId).toBeNull()
    h.s.last = [lastRow('showcase-callback')]
    expect((await lastOutboundCall(CALLER, NOW))!.call.callbackWorkflowId).toBeNull()
    h.s.last = []
    expect(await lastOutboundCall(CALLER, NOW)).toBeNull()
  })
})

describe('handleInboundCall', () => {
  it('connects once a workflow binds the call', async () => {
    h.s.boundAfter = 2
    const r = await handleInboundCall(REQ, NOW)
    expect(r).toEqual({ action: 'connect', callId: expect.any(String), language: 'en' })
    const callId = (r as { callId: string }).callId
    const ins = h.s.sql.find(q => q.sql.includes('INSERT INTO outreach_calls'))!
    expect(ins.params).toEqual([callId, 'c1', 'exotel', 'EX-1', 'en', NOW])
    expect(h.emitWorkflowEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'call.incoming', subjectId: 'c1', dedupeKey: `call:${callId}:incoming` }))
    expect(h.startCallTriggeredRuns).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }), expect.objectContaining({ callId, provider: 'exotel', lastCall: null }), '+911400000000')
    expect(h.createAdminNotification).not.toHaveBeenCalled()
  })

  it('lets a waiting run take the call before starting any trigger.call workflow', async () => {
    h.emitWorkflowEvent.mockResolvedValueOnce({ resumed: 1 })
    h.s.boundAfter = 2
    expect(await handleInboundCall(REQ, NOW)).toMatchObject({ action: 'connect' })
    expect(h.startCallTriggeredRuns).not.toHaveBeenCalled()
  })

  it('passes the returning call and a masked caller to the workflows', async () => {
    h.s.last = [lastRow(CALLBACK_WF)]
    h.s.boundAfter = 2
    await handleInboundCall(REQ, NOW)
    const data = (h.emitWorkflowEvent.mock.calls[0] as any[])[0].data
    expect(data.from).not.toContain('9800000')
    expect(data.contact).toEqual({ id: 'c1', known: true, name: 'Asha', business: 'Asha Stores', language: 'en', kind: 'lead' })
    expect(data.lastCall).toMatchObject({ callId: 'out-1', callbackWorkflowId: CALLBACK_WF })
  })

  it('says the fallback line, closes the call and rings staff when no workflow takes it', async () => {
    const r = await handleInboundCall(REQ, NOW)
    expect(r).toEqual({ action: 'reject', reason: 'no_workflow', say: LINES.en.missed, language: 'en', callId: expect.any(String) })
    expect(h.recordEvent).toHaveBeenCalledWith('c1', 'inbound_call_missed', expect.objectContaining({ data: { reason: 'no_workflow' } }))
    expect(h.createAdminNotification).toHaveBeenCalledWith(expect.objectContaining({ type: 'outreach_inbound_missed', entityId: (r as { callId: string }).callId }))
  })

  it("says it in the caller's language, and tells it for a call it connects", async () => {
    h.s.byPhone = [{ ...CONTACT, language: 'ta' }]
    const r = await handleInboundCall(REQ, NOW)
    expect(r).toMatchObject({ action: 'reject', say: LINES.ta.missed, language: 'ta' })
    expect(LINES.ta.missed).not.toBe(LINES.en.missed)
    h.s.missedRows = []
    expect(await handleInboundCall(REQ, NOW)).toMatchObject({ action: 'connect', language: 'ta' })
  })

  it('connects a call a run bound just as the window closed', async () => {
    h.s.missedRows = []
    expect(await handleInboundCall(REQ, NOW)).toMatchObject({ action: 'connect' })
    expect(h.createAdminNotification).not.toHaveBeenCalled()
  })

  it('answers a retried webhook from the first row', async () => {
    h.s.dup = [{ id: 'in-1', workflow_run_id: 'run-1', language: null }]
    expect(await handleInboundCall(REQ, NOW)).toEqual({ action: 'connect', callId: 'in-1', language: 'en' })
    h.s.dup = [{ id: 'in-2', workflow_run_id: null, language: 'ta' }]
    expect(await handleInboundCall(REQ, NOW)).toEqual({ action: 'reject', reason: 'not_answered', say: LINES.ta.missed, language: 'ta', callId: 'in-2' })
    expect(h.s.sql.some(q => q.sql.includes('INSERT'))).toBe(false)
  })

  it('refuses before routing when the call cannot be taken', async () => {
    expect(await handleInboundCall({ ...REQ, from: '+15550001111' }, NOW)).toMatchObject({ action: 'reject', reason: 'unsupported_number' })
    h.mayReach.mockReturnValueOnce(false)
    expect(await handleInboundCall(REQ, NOW)).toMatchObject({ action: 'reject', reason: 'program_disabled' })
    h.getProgramState.mockRejectedValueOnce(new Error('down'))
    expect(await handleInboundCall(REQ, NOW)).toMatchObject({ action: 'reject', reason: 'program_disabled' })
    h.s.live = [{ '?column?': 1 }]
    expect(await handleInboundCall(REQ, NOW)).toMatchObject({ action: 'reject', reason: 'call_in_progress', say: LINES.en.missed })
    expect(h.emitWorkflowEvent).not.toHaveBeenCalled()
  })

  it('takes Twilio calls only from test numbers', async () => {
    h.getProgramState.mockResolvedValue({ enabled: true, test_numbers: ['+919811111111'] })
    expect(await handleInboundCall({ ...REQ, provider: 'twilio' }, NOW)).toMatchObject({ reason: 'not_test_number' })
    h.readVoiceSettings.mockResolvedValueOnce({ provider: 'twilio_test' })
    expect(await handleInboundCall(REQ, NOW)).toMatchObject({ reason: 'not_test_number' })
    h.getProgramState.mockResolvedValue({ enabled: true, test_numbers: [CALLER] })
    h.s.boundAfter = 2
    expect(await handleInboundCall({ ...REQ, provider: 'twilio' }, NOW)).toMatchObject({ action: 'connect' })
  })

  it('makes a ledger row for an unknown caller', async () => {
    h.s.byPhone = []
    h.s.boundAfter = 2
    await handleInboundCall(REQ, NOW)
    expect(h.upsertRecipient).toHaveBeenCalledWith(CALLER)
    expect((h.emitWorkflowEvent.mock.calls[0] as any[])[0].data.contact).toMatchObject({ id: 'new-c', known: false, business: null })
  })
})

describe('inboundCallOf / claimInboundCall', () => {
  const ID = '55555555-5555-4555-8555-555555555555'

  it('reads only an inbound call by its uuid', async () => {
    expect(await inboundCallOf('nope')).toBeNull()
    expect(h.query).not.toHaveBeenCalled()
    h.s.callRow = [{ contact_id: 'c1', ended_at: null, workflow_run_id: null }]
    expect(await inboundCallOf(ID)).toEqual({ contactId: 'c1', ended: false, runId: null })
    expect(h.s.sql[0].sql).toContain("direction = 'inbound'")
  })

  it('binds the call to the step unless it ended or another run has it', async () => {
    expect(await claimInboundCall(ID, 'c1', { runId: 'run-1', nodeId: 'answer', seq: 3 })).toBe(true)
    expect(h.s.sql[0].params).toEqual([ID, 'c1', 'run-1', 'answer', 3])
    expect(h.s.sql[0].sql).toMatch(/ended_at IS NULL AND \(workflow_run_id IS NULL OR workflow_run_id = \$3\)/)
    h.s.claimRows = []
    expect(await claimInboundCall(ID, 'c1', { runId: 'run-2', nodeId: 'answer', seq: 1 })).toBe(false)
  })
})
