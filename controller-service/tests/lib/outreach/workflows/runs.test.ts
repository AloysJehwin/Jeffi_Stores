// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  query: vi.fn(),
  workflows: new Map<string, any>(),
  versions: new Map<string, any>(),
  getContact: vi.fn(),
  suppressed: vi.fn(),
  advance: vi.fn(),
  emit: vi.fn(),
  refusal: vi.fn(),
  isTest: vi.fn(),
  upsert: vi.fn(),
  forget: vi.fn(),
  endHandoff: vi.fn(),
  cancelJob: vi.fn(async (..._a: unknown[]) => undefined),
}))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: (...a: unknown[]) => h.getContact(...a) }))
vi.mock('@controller/lib/outreach/lead-facts', () => ({ forgetSaid: (...a: unknown[]) => h.forget(...a) }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: (...a: unknown[]) => h.suppressed(...a) }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ maskPhone: (p: string) => `••••${String(p).slice(-4)}` }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ cancelJob: (...a: unknown[]) => h.cancelJob(...a) }))
vi.mock('@controller/lib/outreach/agent/runs', () => ({ endHandoff: (...a: unknown[]) => h.endHandoff(...a) }))
vi.mock('@controller/lib/outreach/workflows/recipient', () => ({
  recipientRefusal: (...a: unknown[]) => h.refusal(...a),
  isTestNumber: (...a: unknown[]) => h.isTest(...a),
  upsertRecipient: (...a: unknown[]) => h.upsert(...a),
}))
vi.mock('@controller/lib/outreach/workflows/run-log', () => ({ logRunEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ advanceRun: (...a: unknown[]) => h.advance(...a), emitWorkflowEvent: (...a: unknown[]) => h.emit(...a) }))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { WorkflowError, getWorkflowRow: async (id: string) => h.workflows.get(id) ?? null, getVersion: async (id: string) => h.versions.get(id) ?? null }
})

import { recordEvent } from '@controller/lib/outreach/events'
import { cancelRun, continueRun, listRuns, rerunRun, startRun } from '@controller/lib/outreach/workflows/runs'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 } })
const g = (nodes: any[]): WorkflowGraph => ({ nodes, edges: [] })

function addWorkflow(graph: WorkflowGraph, over: Record<string, unknown> = {}, id = 'w1') {
  h.workflows.set(id, { id, scope: 'outreach', audience: 'lead', status: 'active', current_version_id: `v-${id}`, draft_graph: graph, ...over })
  h.versions.set(`v-${id}`, { id: `v-${id}`, workflow_id: id, graph })
}

const CONTACT = { id: 'c1', phone: '+919876543210', kind: 'lead', status: 'new', opted_out_at: null }
const PHONE = '+919876543210'

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.workflows.clear()
  h.versions.clear()
  h.query.mockResolvedValue({ rows: [] })
  h.getContact.mockResolvedValue({ ...CONTACT })
  h.suppressed.mockResolvedValue(false)
  h.advance.mockResolvedValue({ status: 'waiting' })
  h.refusal.mockResolvedValue(null)
  h.isTest.mockResolvedValue(false)
  h.upsert.mockImplementation(async (phone: string) => ({ ...CONTACT, phone }))
  h.forget.mockResolvedValue(false)
})

const insertRow = (over: Record<string, unknown> = {}) => ({ id: 'r1', workflow_id: 'w1', version_id: 'v-w1', subject_type: 'contact', subject_id: 'c1', status: 'running', context: {}, started_at: new Date(), updated_at: new Date(), ...over })
const inserts = () => h.query.mock.calls.filter(c => String(c[0]).includes('INSERT INTO workflow_runs'))

describe('startRun: a contact subject', () => {
  beforeEach(() => addWorkflow(g([node('t', 'trigger.manual')])))
  const subject = { type: 'contact' as const, id: 'c1' }

  it('starts a run on the published version at the trigger, and advances it', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow()] })
    const r: any = await startRun({ workflowId: 'w1', subject, source: 'manual' })
    expect(r.run.id).toBe('r1')
    const [sql, params] = h.query.mock.calls[0]
    expect(sql).toContain('ON CONFLICT DO NOTHING')
    expect(params).toEqual(['w1', 'v-w1', 'c1', 't', JSON.stringify({ trigger: { kind: 'trigger.manual', data: {} }, vars: {}, nodes: {} }), 'manual', null, null, false, null, false])
    expect(h.advance).toHaveBeenCalledWith('r1')
    expect(h.upsert).not.toHaveBeenCalled()
  })

  it('does not advance when asked not to', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow()] })
    await startRun({ workflowId: 'w1', subject, source: 'list', sourceRef: 'list:L:c1', advance: false })
    expect(h.advance).not.toHaveBeenCalled()
  })

  it('skips with a reason, never throwing; a contact of any kind is fine (no audience)', async () => {
    expect(await startRun({ workflowId: 'w1', subject: { type: 'order', id: 'o1' } as never, source: 'manual' })).toEqual({ skipped: 'unsupported_subject' })
    expect(await startRun({ workflowId: 'nope', subject, source: 'manual' })).toEqual({ skipped: 'not_found' })
    addWorkflow(g([node('t', 'trigger.manual')]), { status: 'paused' })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'not_active' })
    addWorkflow(g([node('t', 'trigger.manual')]), { current_version_id: null })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'not_published' })
    addWorkflow(g([node('t', 'trigger.manual')]))
    h.getContact.mockResolvedValueOnce(null)
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'no_contact' })
    h.getContact.mockResolvedValueOnce({ ...CONTACT, opted_out_at: '2026-12-01' })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'opted_out' })
    h.suppressed.mockResolvedValueOnce(true)
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'opted_out' })
    h.query.mockResolvedValueOnce({ rows: [insertRow()] })
    h.getContact.mockResolvedValueOnce({ ...CONTACT, kind: 'shopper' })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toHaveProperty('run')
  })

  it('a dry run ignores an opt-out', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow({ is_dry: true })] })
    h.getContact.mockResolvedValueOnce({ ...CONTACT, opted_out_at: '2026-12-01' })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual', dry: true })).toHaveProperty('run')
  })

  it('skips when the contact already has an open run, or the source ref was used', async () => {
    h.query.mockResolvedValueOnce({ rows: [] })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'already_running' })
    h.query.mockResolvedValueOnce({ rows: [] })
    expect(await startRun({ workflowId: 'w1', subject, source: 'event', sourceRef: 'order.delivered:JS-1' })).toEqual({ skipped: 'duplicate_or_open' })
  })

  it('a test run also works on a published workflow that is not active, and a contact subject has no test-number gate', async () => {
    addWorkflow(g([node('t', 'trigger.manual')]), { status: 'draft' })
    h.query.mockResolvedValueOnce({ rows: [insertRow({ source: 'test' })] })
    expect(await startRun({ workflowId: 'w1', subject, source: 'test' })).toHaveProperty('run')
  })

  it("a test number (the workflow's list or the program's) skips the opt-out check and replaces an open run", async () => {
    addWorkflow(g([node('t', 'trigger.manual')]), { settings: { testNumbers: [PHONE] } })
    h.getContact.mockResolvedValue({ ...CONTACT, opted_out_at: '2026-12-01', status: 'not_interested' })
    let n = 0
    h.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO workflow_runs')) return { rows: n++ === 0 ? [] : [insertRow({ id: 'new' })] }
      if (String(sql).includes('(is_test OR $3) AND status')) return { rows: [{ id: 'old' }] }
      if (String(sql).includes("SET status = 'cancelled'")) return { rows: [insertRow({ id: 'old', status: 'cancelled', prior_wait: null })] }
      return { rows: [] }
    })
    const r: any = await startRun({ workflowId: 'w1', subject, source: 'manual' })
    expect(r.run.id).toBe('new')
    expect(h.query.mock.calls.find(c => String(c[0]).includes('(is_test OR $3) AND status'))![1]).toEqual(['w1', 'c1', true])
    expect(h.isTest).not.toHaveBeenCalled()
    addWorkflow(g([node('t', 'trigger.manual')]))
    h.isTest.mockResolvedValue(true)
    n = 0
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toHaveProperty('run')
  })

  it('a test run is not allowed on an unpublished workflow, unless it names a version', async () => {
    addWorkflow(g([node('t', 'trigger.manual')]), { current_version_id: null, status: 'draft' })
    expect(await startRun({ workflowId: 'w1', subject, source: 'test' })).toEqual({ skipped: 'not_published' })
    h.versions.set('v-snap', { id: 'v-snap', workflow_id: 'w1', graph: g([node('t', 'trigger.manual')]) })
    h.query.mockResolvedValueOnce({ rows: [insertRow()] })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual', isTest: true, executionId: 'e1', versionId: 'v-snap' })).toHaveProperty('run')
    expect(h.query.mock.calls[0][1][1]).toBe('v-snap')
  })

  it('a first advance that fails never fails the start', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow()] })
    h.advance.mockRejectedValueOnce(new Error('boom'))
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toHaveProperty('run')
  })
})

describe('startRun: a phone subject', () => {
  beforeEach(() => addWorkflow(g([node('t', 'trigger.manual')])))
  const phoneSubject = (phone = '98765 43210', display?: Record<string, string>) => ({ type: 'phone' as const, phone, ...(display ? { display } : {}) })

  it('normalises the phone, makes the recipient last and starts the run about it', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow()] })
    const r = await startRun({ workflowId: 'w1', subject: phoneSubject('98765 43210', { business_name: 'Acme' }), source: 'manual', triggerData: { a: 1 } })
    expect(r).toHaveProperty('run')
    expect(h.refusal).toHaveBeenCalledWith(PHONE)
    expect(h.upsert).toHaveBeenCalledWith(PHONE, { display: { business_name: 'Acme' }, overwrite: false })
    expect(h.getContact).not.toHaveBeenCalled()
    expect(h.query.mock.calls[0][1][2]).toBe('c1')
    expect(JSON.parse(h.query.mock.calls[0][1][4]).trigger.data).toEqual({ a: 1 })
  })

  it('skips a bad number without touching anything', async () => {
    expect(await startRun({ workflowId: 'w1', subject: phoneSubject('12345'), source: 'manual' })).toEqual({ skipped: 'bad_phone' })
    expect(h.refusal).not.toHaveBeenCalled()
    expect(h.upsert).not.toHaveBeenCalled()
    h.upsert.mockRejectedValueOnce(new Error('bad'))
    expect(await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual' })).toEqual({ skipped: 'bad_phone' })
  })

  it('skips an opted-out or suppressed number before any write, but not in a dry run', async () => {
    h.refusal.mockResolvedValue('opted_out')
    expect(await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual' })).toEqual({ skipped: 'opted_out' })
    expect(h.upsert).not.toHaveBeenCalled()
    h.query.mockResolvedValueOnce({ rows: [insertRow()] })
    expect(await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual', dry: true })).toHaveProperty('run')
    expect(h.refusal).toHaveBeenCalledTimes(1)
  })

  it('a non-dry test only reaches a test number; a dry test reaches any', async () => {
    h.isTest.mockResolvedValue(false)
    expect(await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual', isTest: true })).toEqual({ skipped: 'not_test_number' })
    expect(h.upsert).not.toHaveBeenCalled()
    h.query.mockResolvedValueOnce({ rows: [insertRow()] })
    expect(await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual', isTest: true, dry: true })).toHaveProperty('run')
  })

  it('overwrites the recipient display only for a non-dry test', async () => {
    h.isTest.mockResolvedValue(true)
    h.query.mockResolvedValue({ rows: [insertRow()] })
    await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual', isTest: true })
    expect(h.upsert).toHaveBeenLastCalledWith(PHONE, expect.objectContaining({ overwrite: true }))
    await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual', isTest: true, dry: true })
    expect(h.upsert).toHaveBeenLastCalledWith(PHONE, expect.objectContaining({ overwrite: false }))
    await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual' })
    expect(h.upsert).toHaveBeenLastCalledWith(PHONE, expect.objectContaining({ overwrite: false }))
  })

  it('writes no recipient when the workflow cannot start', async () => {
    addWorkflow(g([]), {})
    expect(await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual' })).toEqual({ skipped: 'no_trigger' })
    expect(h.upsert).not.toHaveBeenCalled()
  })

  it('a new test replaces the older open test run of the same number, once', async () => {
    h.isTest.mockResolvedValue(true)
    let n = 0
    h.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO workflow_runs')) return { rows: n++ === 0 ? [] : [insertRow({ id: 'new' })] } // the first hits the open-run index
      if (String(sql).includes('(is_test OR $3) AND status')) return { rows: [{ id: 'old' }] }
      if (String(sql).includes("SET status = 'cancelled'")) return { rows: [insertRow({ id: 'old', status: 'cancelled', prior_wait: null })] }
      return { rows: [] }
    })
    const r: any = await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual', isTest: true, executionId: 'e1', sourceRef: 'exec:e1:0' })
    expect(r.run.id).toBe('new')
    expect(inserts()).toHaveLength(2)
    expect(h.query.mock.calls.find(c => String(c[0]).includes('(is_test OR $3) AND status'))![1]).toEqual(['w1', 'c1', true])
    expect(h.query.mock.calls.find(c => String(c[0]).includes("SET status = 'cancelled'"))![1]).toEqual(['old', 'replaced_by_new_test'])
  })

  it('a second conflict after replacing is a skip; a non-test run is never replaced', async () => {
    h.query.mockResolvedValueOnce({ rows: [] })
    expect(await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual' })).toEqual({ skipped: 'already_running' })
    expect(inserts()).toHaveLength(1)
    h.query.mockReset()
    h.isTest.mockResolvedValue(true)
    h.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] })
    expect(await startRun({ workflowId: 'w1', subject: phoneSubject(), source: 'manual', isTest: true })).toEqual({ skipped: 'already_running' })
    expect(inserts()).toHaveLength(1)
  })

  it('a run with no subject starts without any recipient', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow({ subject_type: 'none', subject_id: null })] })
    expect(await startRun({ workflowId: 'w1', subject: { type: 'none' }, source: 'schedule' })).toHaveProperty('run')
    expect(h.upsert).not.toHaveBeenCalled()
    expect(h.query.mock.calls[0][1][2]).toBeNull()
  })
})

describe('startRun: a test of a test number starts fresh', () => {
  beforeEach(() => addWorkflow(g([node('t', 'trigger.manual')])))
  const phoneSubject = { type: 'phone' as const, phone: '98765 43210', display: { business_name: 'Sri Ganesh Sweets' } }
  const resets = () => vi.mocked(recordEvent).mock.calls.filter(c => c[1] === 'test_facts_reset')

  it("forgets what a person said on an earlier test before the run is made, then applies this test's inputs", async () => {
    h.isTest.mockResolvedValue(true)
    h.forget.mockResolvedValue(true)
    h.query.mockResolvedValue({ rows: [insertRow()] })
    expect(await startRun({ workflowId: 'w1', subject: phoneSubject, source: 'manual', isTest: true, executionId: 'e1', sourceRef: 'exec:e1:0', advance: false })).toHaveProperty('run')
    expect(h.forget).toHaveBeenCalledTimes(1)
    expect(h.forget.mock.calls[0][1]).toMatchObject({ id: 'c1', phone: PHONE })
    expect(h.forget.mock.invocationCallOrder[0]).toBeLessThan(h.query.mock.invocationCallOrder[0])
    expect(h.upsert).toHaveBeenCalledTimes(2)
    expect(h.upsert).toHaveBeenLastCalledWith(PHONE, { display: { business_name: 'Sri Ganesh Sweets' }, overwrite: true })
    expect(resets()).toEqual([['c1', 'test_facts_reset', { actor: 'workflow:w1', data: { workflowId: 'w1', executionId: 'e1' } }]])
  })

  it('records nothing when nothing was said; a contact subject and a dry test are reset too', async () => {
    h.isTest.mockResolvedValue(true)
    h.query.mockResolvedValue({ rows: [insertRow()] })
    await startRun({ workflowId: 'w1', subject: phoneSubject, source: 'manual', isTest: true, executionId: 'e1' })
    expect(h.forget).toHaveBeenCalledTimes(1)
    expect(h.upsert).toHaveBeenCalledTimes(1)
    expect(resets()).toEqual([])
    h.forget.mockResolvedValue(true)
    await startRun({ workflowId: 'w1', subject: { type: 'contact', id: 'c1' }, source: 'manual', isTest: true, executionId: 'e1' })
    expect(h.forget).toHaveBeenCalledTimes(2)
    expect(h.upsert).toHaveBeenCalledTimes(1)
    await startRun({ workflowId: 'w1', subject: phoneSubject, source: 'manual', isTest: true, dry: true, executionId: 'e1' })
    expect(h.upsert).toHaveBeenLastCalledWith(PHONE, expect.objectContaining({ overwrite: false }))
    expect(resets()).toHaveLength(2)
  })

  it('never touches a live run, a child run or re-run, or a test of a number not on a test list', async () => {
    h.query.mockResolvedValue({ rows: [insertRow()] })
    h.isTest.mockResolvedValue(true)
    await startRun({ workflowId: 'w1', subject: phoneSubject, source: 'manual' })
    await startRun({ workflowId: 'w1', subject: phoneSubject, source: 'list', sourceRef: 'list:L:1' })
    await startRun({ workflowId: 'w1', subject: { type: 'contact', id: 'c1' }, source: 'test', sourceRef: 'sub:p1:n1:3' })
    await startRun({ workflowId: 'w1', subject: phoneSubject, source: 'manual', isTest: true, parentRunId: 'p1' })
    h.isTest.mockResolvedValue(false)
    await startRun({ workflowId: 'w1', subject: phoneSubject, source: 'manual', isTest: true, dry: true })
    expect(h.forget).not.toHaveBeenCalled()
    expect(resets()).toEqual([])
  })

  it('ends an earlier hand-off, so the test is not stopped by it; any other run leaves it', async () => {
    const subject = { type: 'contact' as const, id: 'c1' }
    h.getContact.mockResolvedValue({ ...CONTACT, handoff_at: '2026-12-20T06:00:00Z', handoff_reason: 'wants a person' })
    h.query.mockResolvedValue({ rows: [insertRow()] })
    h.isTest.mockResolvedValue(true)
    await startRun({ workflowId: 'w1', subject, source: 'manual', isTest: true })
    expect(h.endHandoff).toHaveBeenCalledWith('c1', expect.any(Date))
    expect(h.forget.mock.calls[0][1]).toMatchObject({ id: 'c1', handoff_at: null, handoff_reason: null })
    h.endHandoff.mockClear()
    await startRun({ workflowId: 'w1', subject, source: 'manual' })
    await startRun({ workflowId: 'w1', subject, source: 'manual', isTest: true, parentRunId: 'p1' })
    h.isTest.mockResolvedValue(false)
    await startRun({ workflowId: 'w1', subject, source: 'manual', isTest: true, dry: true })
    expect(h.endHandoff).not.toHaveBeenCalled()
  })

  it('a failed reset is logged and never stops the test', async () => {
    h.isTest.mockResolvedValue(true)
    h.forget.mockRejectedValue(new Error('db down'))
    h.query.mockResolvedValue({ rows: [insertRow()] })
    expect(await startRun({ workflowId: 'w1', subject: phoneSubject, source: 'manual', isTest: true })).toHaveProperty('run')
    expect(console.error).toHaveBeenCalledWith('[workflow] test facts reset failed:', 'db down')
  })
})

describe('cancelRun', () => {
  it('records the reason as the outcome, and tells a waiting parent with subject none when the run had none', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow({ id: 'x', status: 'cancelled', subject_type: 'none', subject_id: null, source_ref: 'sub:p:n:1', outcome: 'replaced_by_new_test' })] })
    await cancelRun('x', { id: null, label: 'admin' }, 'replaced_by_new_test')
    expect(h.query.mock.calls[0][1]).toEqual(['x', 'replaced_by_new_test'])
    expect(h.emit).toHaveBeenCalledWith(expect.objectContaining({ subjectType: 'none', subjectId: null }))
  })

  it('defaults the outcome to cancelled', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow({ id: 'x', status: 'cancelled' })] })
    await cancelRun('x', { id: null, label: 'admin' })
    expect(h.query.mock.calls[0][1]).toEqual(['x', null])
    expect(h.cancelJob).not.toHaveBeenCalled()
  })

  it('ends the job of a call node it waited on, which a call.ended wait does not name', async () => {
    const prior_wait = { event: 'call.ended', match: { callId: 'k1' }, nodeId: 'call' }
    h.query.mockResolvedValueOnce({ rows: [insertRow({ id: 'x', status: 'cancelled', context: { nodes: { call: { callId: 'k1', jobId: 'j1' } } }, prior_wait })] })
    await cancelRun('x', { id: null, label: 'admin:a1' })
    expect(h.cancelJob).toHaveBeenCalledWith('j1', 'admin:a1', 'workflow_cancelled')
  })

  it('ends the job an agent node waited on', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow({ id: 'x', status: 'cancelled', prior_wait: { event: 'agent.finished', match: { jobId: 'j2' }, nodeId: 'agent' } })] })
    await cancelRun('x', { id: null, label: 'admin' })
    expect(h.cancelJob).toHaveBeenCalledWith('j2', 'admin', 'workflow_cancelled')
  })

  it('ends every job a team still works on', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow({ id: 'x', status: 'cancelled', prior_wait: { event: 'agent.finished', match: { jobId: ['j3', 'j4'] }, nodeId: 'team' } })] })
    await cancelRun('x', { id: null, label: 'admin' })
    expect(h.cancelJob.mock.calls).toEqual([['j3', 'admin', 'workflow_cancelled'], ['j4', 'admin', 'workflow_cancelled']])
  })

  it('ends the jobs its parallel branches waited on: an agent’s, and the one of a call', async () => {
    const context = { _branched: true, nodes: { call2: { callId: 'k2', jobId: 'j5' } } }
    const waits = [{ event: 'call.ended', match: { callId: 'k2' }, nodeId: 'call2' }, { event: 'agent.finished', match: { jobId: 'j6' }, nodeId: 'agent' }, null]
    h.query
      .mockResolvedValueOnce({ rows: [insertRow({ id: 'x', status: 'cancelled', context, prior_wait: null })] })
      .mockResolvedValueOnce({ rows: waits.map((wait, i) => ({ id: `b${i}`, run_id: 'x', status: 'waiting', wait })) })
    await cancelRun('x', { id: null, label: 'admin' })
    expect(h.query.mock.calls[1]).toEqual([expect.stringContaining('FROM workflow_run_branches'), ['x']])
    expect(h.cancelJob.mock.calls.map(c => c[0])).toEqual(['j5', 'j6'])
  })
})

describe('continueRun', () => {
  it('wakes a held or paused run now and advances it', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ workflow_id: 'w1' }] })
    expect(await continueRun('x', { id: 'a1', label: 'admin:a1' })).toEqual({ status: 'waiting' })
    const [sql, params] = h.query.mock.calls[0]
    expect(sql).toContain('wake_at = now()')
    expect(sql).toContain('wait IS NULL')
    expect(params).toEqual(['x'])
    expect(h.advance).toHaveBeenCalledWith('x')
  })

  it('leaves a run that is not parked on a hold or a pause alone', async () => {
    h.query.mockResolvedValueOnce({ rows: [] })
    expect(await continueRun('x', { id: 'a1', label: 'admin:a1' })).toBeNull()
    expect(h.advance).not.toHaveBeenCalled()
  })

  it('reads a run another advancer holds as still waiting', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ workflow_id: 'w1' }] })
    h.advance.mockResolvedValueOnce(null)
    expect(await continueRun('x', { id: 'a1', label: 'admin:a1' })).toEqual({ status: 'waiting' })
  })
})

describe('run labels', () => {
  it('name the run by what its trigger data holds plus the masked phone', async () => {
    addWorkflow(g([node('t', 'trigger.manual')]))
    h.query.mockResolvedValueOnce({
      rows: [
        insertRow({ id: 'a', context: { trigger: { kind: 'trigger.manual', data: { business_name: 'Sri Ganesh Sweets' } } }, phone: PHONE, owner_name: 'Raj', business_name: 'Old' }),
        insertRow({ id: 'b', context: { trigger: { kind: 'trigger.manual', data: {} } }, phone: PHONE, owner_name: 'Raj', business_name: null }),
        insertRow({ id: 'c', subject_type: 'none', subject_id: null, context: { trigger: { kind: 'trigger.webhook', data: { store_name: 'Asha Saris' } } } }),
      ],
    })
    const out = await listRuns('w1')
    expect(out.map(r => r.subject.label)).toEqual(['Sri Ganesh Sweets · ••••3210', 'Raj', 'Asha Saris'])
    expect(out[0].contact).toEqual({ id: 'c1', name: 'Raj', phone: '••••3210' })
  })
})

describe('rerunRun', () => {
  const orig = (over: Record<string, unknown> = {}) => insertRow({ id: 'o1', status: 'failed', version_id: 'v-w1', context: { trigger: { kind: 'trigger.manual', data: { a: 1 } }, vars: {}, nodes: {} }, ...over })

  it('re-runs a run that had no subject as one with none', async () => {
    addWorkflow(g([node('t', 'trigger.manual')]))
    h.query.mockResolvedValueOnce({ rows: [orig({ subject_type: 'none', subject_id: null })] }).mockResolvedValueOnce({ rows: [insertRow({ id: 'n', subject_type: 'none', subject_id: null })] })
    const r: any = await rerunRun('o1', { id: null, label: 'admin' })
    expect(r.run.id).toBe('n')
    expect(h.query.mock.calls[1][1][2]).toBeNull()
  })

  describe('a run that already called them', () => {
    const route = (rang: boolean) =>
      h.query.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM workflow_runs WHERE id')) return { rows: [orig({ status: 'cancelled', current_node_id: 'compose' })] }
        if (sql.includes('FROM outreach_calls')) return { rows: rang ? [{ '?column?': 1 }] : [] }
        if (sql.includes('INSERT INTO workflow_runs')) return { rows: [insertRow({ id: 'n' })] }
        return { rows: [] }
      })
    const graph = () => g([node('t', 'trigger.manual'), node('call', 'phone_call', { operation: 'place' }), { ...node('compose', 'showcase'), label: 'Compose site' }])

    it('is not re-run from the start, and is told the step to go on from', async () => {
      addWorkflow(graph())
      route(true)
      await expect(rerunRun('o1', { id: null, label: 'admin' })).rejects.toMatchObject({ status: 409, code: 'already_called', message: expect.stringContaining('"Compose site" where it stopped') })
      expect(inserts()).toHaveLength(0)
    })

    it('goes on from a step without calling again', async () => {
      addWorkflow(graph())
      route(true)
      const r: any = await rerunRun('o1', { id: null, label: 'admin' }, { fromNodeId: 'compose' })
      expect(r.run.id).toBe('n')
      expect(h.query.mock.calls.some(c => String(c[0]).includes('FROM outreach_calls'))).toBe(false)
    })

    it('a call that never rang them is no reason to stop a re-run from the start', async () => {
      addWorkflow(graph())
      route(false)
      const r: any = await rerunRun('o1', { id: null, label: 'admin' })
      expect(r.run.id).toBe('n')
    })
  })

  it('refuses a subject of another kind', async () => {
    addWorkflow(g([node('t', 'trigger.manual')]))
    h.query.mockResolvedValueOnce({ rows: [orig({ subject_type: 'order', subject_id: 'o9' })] })
    await expect(rerunRun('o1', { id: null, label: 'admin' })).rejects.toMatchObject({ status: 400 })
  })
})
