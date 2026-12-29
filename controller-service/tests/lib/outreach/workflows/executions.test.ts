// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  advanceRun: vi.fn(async (..._a: unknown[]) => ({ status: 'running' })),
  query: vi.fn(),
  release: vi.fn(),
  workflows: new Map<string, any>(),
  versions: new Map<string, any>(),
  getList: vi.fn(),
  startRun: vi.fn(),
  listRuns: vi.fn(),
  cancelRun: vi.fn(),
  event: vi.fn(),
  refusal: vi.fn(),
  isTest: vi.fn(),
  snapshot: vi.fn(),
  advertising: vi.fn(),
  checkNumbers: vi.fn(),
  clearTicked: vi.fn(),
}))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query, connect: async () => ({ query: h.query, release: h.release }) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: (...a: unknown[]) => h.event(...a) }))
vi.mock('@controller/lib/outreach/lists', () => ({ getList: (...a: unknown[]) => h.getList(...a) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({
  startRun: (...a: unknown[]) => h.startRun(...a),
  listRuns: (...a: unknown[]) => h.listRuns(...a),
  cancelRun: (...a: unknown[]) => h.cancelRun(...a),
}))
vi.mock('@controller/lib/outreach/workflows/recipient', () => ({ recipientRefusal: (...a: unknown[]) => h.refusal(...a), isTestNumber: (...a: unknown[]) => h.isTest(...a) }))
vi.mock('@controller/lib/outreach/workflows/test-version', () => ({ snapshotDraftForTest: (...a: unknown[]) => h.snapshot(...a) }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ advanceRun: (...a: unknown[]) => h.advanceRun(...a) }))
vi.mock('@controller/lib/outreach/workflows/dnd-gate', () => ({
  hasAdvertisingCall: (...a: unknown[]) => h.advertising(...a),
  checkStartNumbers: (...a: unknown[]) => h.checkNumbers(...a),
}))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { WorkflowError, getWorkflowRow: async (id: string) => h.workflows.get(id) ?? null, getVersion: async (id: string) => h.versions.get(id) ?? null }
})

import { againExecution, cancelExecution, createExecution, deleteExecution, executionInputs, getExecution, listExecutions, startDueExecutions, ExecutionInputError } from '@controller/lib/outreach/workflows/executions'

const actor = { id: 'a1', label: 'admin:a1' }
const INPUTS = [
  { name: 'phone', type: 'phone', required: true },
  { name: 'business_name', type: 'text', required: true },
  { name: 'rating', type: 'number' },
  { name: 'source', type: 'select', options: ['google_maps', 'justdial'] },
  { name: 'city', type: 'text' },
]
const graphOf = (config: Record<string, unknown> = { inputs: INPUTS }) => ({ nodes: [{ id: 't', type: 'trigger.manual', config, position: { x: 0, y: 0 } }], edges: [] })
const row = (over: Record<string, unknown> = {}) => ({ phone: '9876543210', business_name: 'Acme', rating: '4.6', ...over })
const coerced = (over: Record<string, unknown> = {}) => ({ phone: '+919876543210', business_name: 'Acme', rating: 4.6, ...over })
const sqlCalls = (prefix: string) => h.query.mock.calls.filter(c => String(c[0]).trimStart().startsWith(prefix))

// What the fake DB answers.
let locked: any
let page: Record<string, unknown>[]
let dueIds: string[]
let completedRows: any[]
let execRow: any

const exec = (over: Record<string, unknown> = {}) => ({
  id: 'e1', workflow_id: 'w1', version_id: 'v1', mode: 'production', status: 'scheduled', source: { kind: 'rows' }, inputs: [], total: 0, started: 0, cursor: null,
  scheduled_at: new Date('2026-12-02T09:00:00Z'), repeat: null, parent_id: null, error: null, created_by: 'admin:a1', created_at: new Date('2026-12-02T08:00:00Z'), started_at: null, finished_at: null, ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.workflows.clear()
  h.versions.clear()
  h.workflows.set('w1', { id: 'w1', scope: 'outreach', status: 'draft', current_version_id: 'v1', draft_graph: graphOf({ inputs: [...INPUTS, { name: 'draft_only', type: 'text' }] }) })
  h.versions.set('v1', { id: 'v1', graph: graphOf() })
  h.getList.mockResolvedValue(null)
  h.refusal.mockResolvedValue(null)
  h.isTest.mockResolvedValue(true)
  h.snapshot.mockResolvedValue({ versionId: 'v-snap', version: -1 })
  h.advertising.mockResolvedValue(false)
  h.clearTicked.mockResolvedValue(undefined)
  h.checkNumbers.mockResolvedValue(h.clearTicked)
  h.startRun.mockImplementation(async () => ({ run: { id: 'r' } }))
  h.listRuns.mockResolvedValue([])
  h.cancelRun.mockResolvedValue(null)
  h.event.mockResolvedValue(undefined)
  locked = exec()
  page = []
  dueIds = []
  completedRows = []
  execRow = { ...exec(), workflow_name: 'Showcase', version_number: 2, list_name: null, counts: { running: 1 } }
  h.query.mockImplementation(async (sql: string) => {
    const s = sql.trimStart()
    if (s.startsWith('INSERT INTO workflow_executions')) return { rows: [{ id: 'e-new' }] }
    if (s.includes('FOR NO KEY UPDATE SKIP LOCKED')) return { rows: locked ? [locked] : [] }
    if (s.startsWith('SELECT id, phone')) return { rows: page }
    if (s.startsWith('SELECT count(*)::int AS n FROM outreach_contacts')) return { rows: [{ n: 120 }] }
    if (s.startsWith('SELECT id FROM workflow_executions WHERE status IN')) return { rows: dueIds.map(id => ({ id })) }
    if (s.startsWith("UPDATE workflow_executions e SET status = 'completed'")) return { rows: completedRows }
    if (s.startsWith('SELECT e.*')) return { rows: [execRow] }
    return { rows: [] }
  })
})

describe('executionInputs', () => {
  it('returns the trigger inputs, the phone input the run is about and the pinned rows (published version)', async () => {
    h.versions.set('v1', { id: 'v1', graph: graphOf({ inputs: INPUTS, subject: 'phone', sample: [{ phone: '9000000012' }, 'junk'] }) })
    const r = await executionInputs('w1')
    expect(r.inputs.map(i => i.name)).toEqual(['phone', 'business_name', 'rating', 'source', 'city'])
    expect(r.subject).toBe('phone')
    expect(r.sample).toEqual([{ phone: '9000000012' }])
  })

  it('draft reads the draft graph; an unpublished workflow falls back to it', async () => {
    expect((await executionInputs('w1', true)).inputs.map(i => i.name)).toContain('draft_only')
    expect((await executionInputs('w1')).inputs.map(i => i.name)).not.toContain('draft_only')
    h.workflows.set('w1', { ...h.workflows.get('w1'), current_version_id: null })
    expect((await executionInputs('w1')).inputs.map(i => i.name)).toContain('draft_only')
  })

  it('a workflow with no declared inputs gets the suggestion, and reads no store, owner or audience data', async () => {
    h.versions.set('v1', { id: 'v1', graph: { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }, { id: 'w', type: 'whatsapp.text', config: { text: 'Hi {{input.name}}' }, position: { x: 0, y: 0 } }], edges: [] } })
    const r = await executionInputs('w1')
    expect(r.inputs.map(i => i.name)).toEqual(['phone', 'name'])
    expect(r.subject).toBe('phone')
    expect(h.query).not.toHaveBeenCalled()
  })

  it('a store or platform event gives its fixed fields', async () => {
    h.versions.set('v1', { id: 'v1', graph: graphOf({ event: 'trial.ending' }) })
    h.versions.get('v1').graph.nodes[0].type = 'trigger.event'
    const r = await executionInputs('w1')
    expect(r.inputs.map(i => i.name)).toEqual(expect.arrayContaining(['phone', 'owner_name', 'store_name', 'days_left']))
    expect(r.subject).toBe('phone')
  })

  it('404 for an unknown workflow', async () => {
    await expect(executionInputs('nope')).rejects.toMatchObject({ status: 404 })
  })
})

describe('createExecution: what is refused', () => {
  const rows = (n: number) => ({ kind: 'rows' as const, rows: Array.from({ length: n }, (_, i) => row({ phone: `98765432${String(10 + i)}` })) })

  it('needs a published workflow, unless it tests the draft', async () => {
    await expect(createExecution({ workflowId: 'nope', mode: 'test', source: rows(1) }, actor)).rejects.toMatchObject({ status: 404 })
    h.workflows.set('w1', { ...h.workflows.get('w1'), current_version_id: null })
    await expect(createExecution({ workflowId: 'w1', mode: 'test', source: rows(1) }, actor)).rejects.toMatchObject({ status: 409 })
    await createExecution({ workflowId: 'w1', mode: 'test', dry: true, draft: true, source: rows(1) }, actor)
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(1)
  })

  it('only a test may run the draft, and only a test may be dry', async () => {
    await expect(createExecution({ workflowId: 'w1', mode: 'production', draft: true, source: rows(1) }, actor)).rejects.toBeInstanceOf(ExecutionInputError)
    await expect(createExecution({ workflowId: 'w1', mode: 'production', dry: true, source: rows(1) }, actor)).rejects.toBeInstanceOf(ExecutionInputError)
    expect(h.snapshot).not.toHaveBeenCalled()
  })

  it('a test takes 1 to 5 rows', async () => {
    await expect(createExecution({ workflowId: 'w1', mode: 'test', dry: true, source: rows(6) }, actor)).rejects.toBeInstanceOf(ExecutionInputError)
    await expect(createExecution({ workflowId: 'w1', mode: 'test', dry: true, source: rows(0) }, actor)).rejects.toBeInstanceOf(ExecutionInputError)
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(0)
    await createExecution({ workflowId: 'w1', mode: 'test', dry: true, source: rows(5) }, actor)
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(1)
  })

  it('rows are capped at 5000 in production', async () => {
    await expect(createExecution({ workflowId: 'w1', mode: 'production', source: rows(5001) }, actor)).rejects.toBeInstanceOf(ExecutionInputError)
  })

  it('refuses a list for a test', async () => {
    const err = await createExecution({ workflowId: 'w1', mode: 'test', source: { kind: 'list', listId: 'L1' } }, actor).catch(e => e)
    expect(err).toBeInstanceOf(ExecutionInputError)
    expect(err.message).toContain('list is for a production')
    expect(h.getList).not.toHaveBeenCalled()
  })

  it('names the problems per row: required, type and phone', async () => {
    const err = await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [row(), row({ business_name: '', rating: 'high' }), row({ phone: '123' })] } }, actor).catch(e => e)
    expect(err).toBeInstanceOf(ExecutionInputError)
    expect(err.status).toBe(400)
    expect(err.rows).toEqual([
      { row: 1, missing: ['business_name'], problems: [{ field: 'business_name', message: 'is required' }, { field: 'rating', message: 'must be a number' }] },
      { row: 2, missing: [], problems: [{ field: 'phone', message: 'not a valid Indian mobile number' }] },
    ])
    expect(err.missing).toEqual(['business_name'])
    expect(err.message).toBe('Row 2: Business name is required')
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(0)
  })

  it('a non-dry test to a non-test number is refused per row, a dry one is not', async () => {
    h.isTest.mockImplementation(async (p: string) => p === '+919876543210')
    const bad = { kind: 'rows' as const, rows: [row(), row({ phone: '9876543211' })] }
    const err = await createExecution({ workflowId: 'w1', mode: 'test', source: bad }, actor).catch(e => e)
    expect(err.message).toBe(`Row 2: +919876543211 is not a test number (the workflow's Settings › Test numbers)`)
    expect(err.rows).toEqual([{ row: 1, missing: [], problems: [], error: `+919876543211 is not a test number (the workflow's Settings › Test numbers)` }])
    // The test number is never refused, so only the other one is checked.
    expect(h.refusal).toHaveBeenCalledTimes(1)
    await createExecution({ workflowId: 'w1', mode: 'test', dry: true, source: bad }, actor)
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(1)
  })

  it('an opted-out number is refused for a real run, but not for a dry one or a test number', async () => {
    h.isTest.mockResolvedValue(false)
    h.refusal.mockResolvedValueOnce('opted_out')
    const err = await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [row()] } }, actor).catch(e => e)
    expect(err.rows[0].error).toBe('Opted out or suppressed')
    h.refusal.mockResolvedValue('suppressed')
    await createExecution({ workflowId: 'w1', mode: 'test', dry: true, source: { kind: 'rows', rows: [row()] } }, actor)
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(1)
    h.isTest.mockResolvedValue(true)
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [row()] } }, actor)
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(2)
  })

  it('a test never repeats', async () => {
    const err = await createExecution({ workflowId: 'w1', mode: 'test', dry: true, source: { kind: 'rows', rows: [row()] }, schedule: { repeat: 'daily' } }, actor).catch(e => e)
    expect(err.message).toContain('A test runs once')
  })

  it('refuses a bad schedule', async () => {
    await expect(createExecution({ workflowId: 'w1', mode: 'production', source: rows(1), schedule: { at: 'tomorrow-ish' } }, actor)).rejects.toBeInstanceOf(ExecutionInputError)
    await expect(createExecution({ workflowId: 'w1', mode: 'production', source: rows(1), schedule: { repeat: 'hourly' as never } }, actor)).rejects.toBeInstanceOf(ExecutionInputError)
  })
})

describe('createExecution: rows and lists', () => {
  it('stores the typed rows coerced and unchanged otherwise, with no outreach_contacts query before the insert', async () => {
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [{ ...row(), notes: ' call after 5 ', 'contact.city': 'Pune', 'input.source': 'justdial', 'trigger.data.extra': 1 }] } }, actor)
    expect(JSON.parse(sqlCalls('INSERT INTO workflow_executions')[0][1][4])).toEqual([coerced({ notes: 'call after 5', city: 'Pune', source: 'justdial', extra: 1 })])
    expect(h.query.mock.calls.filter(c => String(c[0]).includes('outreach_contacts'))).toHaveLength(0)
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('a list must cover every required input (a column of the list or a mapped one), and have contacts', async () => {
    h.versions.set('v1', { id: 'v1', graph: graphOf({ inputs: [...INPUTS, { name: 'gstin', type: 'text', required: true }] }) })
    h.getList.mockResolvedValue({ id: 'L1', mapping: { city: 'City' } })
    const err = await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'L1' } }, actor).catch(e => e)
    expect(err.missing).toEqual(['gstin'])
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'L1', mapping: { gstin: 'GST No', ' ': 'x', city: '' } } }, actor)
    const ins = sqlCalls('INSERT INTO workflow_executions')[0][1]
    expect(ins[3]).toBe(JSON.stringify({ kind: 'list', listId: 'L1', mapping: { gstin: 'GST No' } }))
    expect(ins[5]).toBe(120)
    h.getList.mockResolvedValue(null)
    await expect(createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'L9' } }, actor)).rejects.toMatchObject({ status: 404 })
  })

  it('a list with the default columns and no mapping starts as the plain source', async () => {
    h.getList.mockResolvedValue({ id: 'L1', mapping: {} })
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'L1' } }, actor)
    expect(sqlCalls('INSERT INTO workflow_executions')[0][1][3]).toBe(JSON.stringify({ kind: 'list', listId: 'L1' }))
  })
})

describe('createExecution: the DND rule of an advertising call', () => {
  beforeEach(() => h.advertising.mockResolvedValue(true))
  const insertAt = () => h.query.mock.invocationCallOrder[h.query.mock.calls.findIndex(c => String(c[0]).trimStart().startsWith('INSERT INTO workflow_executions'))]

  it('a production start by hand checks every typed number with the ticks, and clears the ticked ones just before the insert', async () => {
    const dnd = [{ phone: '9876543210', evidence: 'consent' as const }]
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [row()] }, dnd }, actor)
    expect(h.advertising).toHaveBeenCalledWith(graphOf())
    expect(h.checkNumbers).toHaveBeenCalledWith([coerced()], 'phone', dnd, undefined, actor)
    expect(h.clearTicked).toHaveBeenCalledTimes(1)
    expect(h.clearTicked.mock.invocationCallOrder[0]).toBeLessThan(insertAt())
  })

  it('a number refused there stops the start with its row: nothing is made and nobody cleared', async () => {
    const error = 'Not checked against the do-not-disturb list yet: tick that the shop agreed to a call or that you checked this number'
    h.checkNumbers.mockRejectedValue(new ExecutionInputError(`Row 1: ${error}`, undefined, [{ row: 0, missing: [], problems: [], error }]))
    const err = await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [row()] } }, actor).catch(e => e)
    expect(err).toBeInstanceOf(ExecutionInputError)
    expect(err.rows).toEqual([{ row: 0, missing: [], problems: [], error }])
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(0)
    expect(h.clearTicked).not.toHaveBeenCalled()
  })

  it('a test, a list (nobody at the screen: the call ends it) and a workflow without an advertising call are not checked here', async () => {
    await createExecution({ workflowId: 'w1', mode: 'test', dry: true, source: { kind: 'rows', rows: [row()] } }, actor)
    h.getList.mockResolvedValue({ id: 'L1', mapping: {} })
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'L1' } }, actor)
    expect(h.checkNumbers).not.toHaveBeenCalled()
    h.advertising.mockResolvedValue(false)
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [row()] } }, actor)
    expect(h.checkNumbers).not.toHaveBeenCalled()
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(3)
  })
})

describe('createExecution: a draft test', () => {
  it('snapshots the draft after the rows pass and runs that version, checking rows against the draft schema', async () => {
    const err = await createExecution({ workflowId: 'w1', mode: 'test', dry: true, draft: true, source: { kind: 'rows', rows: [row({ phone: '1' })] } }, actor).catch(e => e)
    expect(err).toBeInstanceOf(ExecutionInputError)
    expect(h.snapshot).not.toHaveBeenCalled()
    await createExecution({ workflowId: 'w1', mode: 'test', dry: true, draft: true, source: { kind: 'rows', rows: [row({ draft_only: ' x ' })] } }, actor)
    expect(h.snapshot).toHaveBeenCalledWith('w1', actor)
    const ins = sqlCalls('INSERT INTO workflow_executions')[0][1]
    expect(ins[1]).toBe('v-snap')
    expect(JSON.parse(ins[4])[0].draft_only).toBe('x')
  })

  it('an invalid draft is the snapshot error and nothing is inserted', async () => {
    h.snapshot.mockRejectedValueOnce(Object.assign(new Error('Fix the problems'), { status: 409 }))
    await expect(createExecution({ workflowId: 'w1', mode: 'test', dry: true, draft: true, source: { kind: 'rows', rows: [row()] } }, actor)).rejects.toMatchObject({ status: 409 })
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(0)
  })

  it('a test of the published version uses it, without a snapshot', async () => {
    await createExecution({ workflowId: 'w1', mode: 'test', dry: true, source: { kind: 'rows', rows: [row()] } }, actor)
    expect(h.snapshot).not.toHaveBeenCalled()
    expect(sqlCalls('INSERT INTO workflow_executions')[0][1][1]).toBe('v1')
  })
})

describe('createExecution: starting', () => {
  it('a test due now starts in the request: a phone subject with display fields, the coerced row as trigger data, versions pinned', async () => {
    locked = exec({ mode: 'test', dry: true, id: 'e-new', total: 2, inputs: [coerced({ owner_name: 'Asha', city: 'Pune' }), coerced({ phone: '+919876543211', notes: 'x' })], scheduled_at: new Date(Date.now() - 1000) })
    const out = await createExecution({ workflowId: 'w1', mode: 'test', dry: true, source: { kind: 'rows', rows: [row({ owner_name: 'Asha', city: 'Pune' }), row({ phone: '9876543211', notes: 'x' })] } }, actor)
    expect(out).toMatchObject({ id: 'e1', workflowName: 'Showcase', version: 2, counts: { running: 1, waiting: 0 } })
    expect(h.startRun).toHaveBeenNthCalledWith(1, {
      workflowId: 'w1',
      subject: { type: 'phone', phone: '+919876543210', display: { business_name: 'Acme', name: 'Asha', city: 'Pune' } },
      source: 'manual', sourceRef: 'exec:e-new:0',
      triggerData: coerced({ owner_name: 'Asha', city: 'Pune' }),
      advance: false, executionId: 'e-new', isTest: true, dry: true, versionId: 'v1',
    })
    expect(h.startRun.mock.calls[1][0]).toMatchObject({ sourceRef: 'exec:e-new:1', triggerData: coerced({ phone: '+919876543211', notes: 'x' }) })
    // Advanced after the batch commits, not under the execution's row lock.
    expect(h.advanceRun.mock.calls).toEqual([['r'], ['r']])
    const commit = h.query.mock.calls.findIndex(c => c[0] === 'COMMIT')
    expect(h.advanceRun.mock.invocationCallOrder[0]).toBeGreaterThan(h.query.mock.invocationCallOrder[commit])
    expect(sqlCalls('UPDATE workflow_executions SET started')[0][1].slice(0, 5)).toEqual(['e-new', 2, 2, null, 'running'])
  })

  it('a row with no phone starts a run with no subject', async () => {
    h.versions.set('v1', { id: 'v1', graph: graphOf({ inputs: [{ name: 'note', type: 'text' }] }) })
    locked = exec({ id: 'e-new', total: 1, inputs: [{ note: 'hi' }] })
    dueIds = ['e-new']
    await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(h.startRun.mock.calls[0][0]).toMatchObject({ subject: { type: 'none' }, triggerData: { note: 'hi' } })
    expect(h.startRun.mock.calls[0][0]).not.toHaveProperty('versionId')
  })

  it('a test scheduled for later waits for the cron; a production one too', async () => {
    await createExecution({ workflowId: 'w1', mode: 'test', dry: true, source: { kind: 'rows', rows: [row()] }, schedule: { at: new Date(Date.now() + 3600_000).toISOString() } }, actor)
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [row()] } }, actor)
    expect(h.startRun).not.toHaveBeenCalled()
    expect(sqlCalls('SELECT * FROM workflow_executions')).toHaveLength(0)
  })
})

describe('startDueExecutions: a list', () => {
  const listRow = (i: number, over: Record<string, unknown> = {}) => ({ id: `id-${String(i).padStart(3, '0')}`, phone: `+9198765${String(10000 + i)}`, business_name: `Shop ${i}`, owner_name: null, category: null, city: null, address: null, source: 'google_maps', language: null, extra: { plan: 'pro' }, ...over })

  it('applies the mapping, coerces each row and starts a phone run per contact', async () => {
    h.versions.set('v1', { id: 'v1', graph: graphOf({ inputs: [{ name: 'mobile', type: 'phone', required: true }, { name: 'business_name', type: 'text' }, { name: 'tier', type: 'text' }, { name: 'source', type: 'select', options: ['google_maps'] }], subject: 'mobile' }) })
    dueIds = ['e1']
    locked = exec({ source: { kind: 'list', listId: 'L1', mapping: { mobile: 'phone', tier: 'plan' } }, total: 2 })
    page = [listRow(1), listRow(2)]
    const sum = await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sum).toMatchObject({ picked: 1, started: 2, skipped: 0 })
    expect(h.startRun.mock.calls[0][0]).toMatchObject({
      subject: { type: 'phone', phone: '+919876510001', display: { business_name: 'Shop 1' } },
      triggerData: { mobile: '+919876510001', business_name: 'Shop 1', tier: 'pro', source: 'google_maps', phone: '+919876510001', plan: 'pro' },
      sourceRef: 'exec:e1:0',
    })
    expect(h.startRun.mock.calls[0][0].triggerData).not.toHaveProperty('city')
  })

  it('a row that does not fit the schema is skipped with the reason, the rest start', async () => {
    h.versions.set('v1', { id: 'v1', graph: graphOf({ inputs: [{ name: 'phone', type: 'phone', required: true }, { name: 'plan', type: 'number' }] }) })
    dueIds = ['e1']
    locked = exec({ source: { kind: 'list', listId: 'L1' }, total: 2 })
    page = [listRow(1), listRow(2, { phone: 'x1', extra: { plan: 5 } })]
    const sum = await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sum).toMatchObject({ started: 0, skipped: 2 })
    const upd = sqlCalls('UPDATE workflow_executions SET started')[0][1]
    expect(JSON.parse(upd[5]).map((x: { row: number; reason: string }) => [x.row, x.reason])).toEqual([
      [0, 'invalid: plan must be a number'],
      [1, 'invalid: phone not a valid Indian mobile number'],
    ])
    expect(h.startRun).not.toHaveBeenCalled()
  })
})

describe('startDueExecutions', () => {
  it('creates a batch of 50 runs for a list and moves the cursor', async () => {
    dueIds = ['e1']
    locked = exec({ source: { kind: 'list', listId: 'L1' }, total: 120 })
    page = Array.from({ length: 50 }, (_, i) => ({ id: `id-${String(i).padStart(2, '0')}`, phone: `+9198765${10000 + i}`, business_name: 'Acme', extra: { plan: 'pro' } }))
    const sum = await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sum).toMatchObject({ picked: 1, started: 50, skipped: 0 })
    const q = sqlCalls('SELECT id, phone')[0]
    expect(q[0]).toContain('LIMIT 50')
    expect(q[1]).toEqual(['L1', null])
    expect(h.startRun).toHaveBeenCalledTimes(50)
    expect(h.startRun.mock.calls[0][0]).toMatchObject({ subject: { type: 'phone', phone: '+919876510000' }, sourceRef: 'exec:e1:0', triggerData: { plan: 'pro', business_name: 'Acme' }, advance: false, executionId: 'e1' })
    expect(h.startRun.mock.calls[49][0]).toMatchObject({ sourceRef: 'exec:e1:49' })
    expect(sqlCalls('UPDATE workflow_executions SET started')[0][1].slice(0, 5)).toEqual(['e1', 50, 120, 'id-49', 'starting'])
    expect(sqlCalls('COMMIT')).toHaveLength(1)
  })

  it('continues from the cursor and finishes with a short page, fixing the total to what was there', async () => {
    dueIds = ['e1']
    locked = exec({ status: 'starting', source: { kind: 'list', listId: 'L1' }, total: 120, started: 100, cursor: 'id-99' })
    page = Array.from({ length: 12 }, (_, i) => ({ id: `id-${100 + i}`, phone: `+9198765${10100 + i}`, business_name: 'Acme', extra: null }))
    await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sqlCalls('SELECT id, phone')[0][1]).toEqual(['L1', 'id-99'])
    expect(h.startRun.mock.calls[0][0]).toMatchObject({ sourceRef: 'exec:e1:100' })
    expect(sqlCalls('UPDATE workflow_executions SET started')[0][1].slice(0, 5)).toEqual(['e1', 112, 112, 'id-111', 'running'])
  })

  it('counts a subject with an open run as skipped, not failed, and still moves on', async () => {
    dueIds = ['e1']
    locked = exec({ inputs: [row(), row({ phone: '9876543211' }), row({ phone: '9876543212' })], total: 3 })
    h.startRun.mockResolvedValueOnce({ run: { id: 'r1' } }).mockResolvedValueOnce({ skipped: 'duplicate_or_open' }).mockResolvedValueOnce({ run: { id: 'r3' } })
    const sum = await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sum).toMatchObject({ picked: 1, started: 2, skipped: 1, failed: 0 })
    expect(sqlCalls('UPDATE workflow_executions SET started')[0][1].slice(0, 5)).toEqual(['e1', 3, 3, null, 'running'])
  })

  it('a row the run refuses is skipped with its reason and the rest start', async () => {
    dueIds = ['e1']
    locked = exec({ inputs: [row(), row({ phone: '9876543211' })], total: 2 })
    h.startRun.mockResolvedValueOnce({ skipped: 'bad_phone' })
    const sum = await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sum).toMatchObject({ started: 1, skipped: 1 })
    expect(h.startRun).toHaveBeenCalledTimes(2)
    expect(JSON.parse(sqlCalls('UPDATE workflow_executions SET started')[0][1][5])).toEqual([{ row: 0, reason: 'bad_phone', label: expect.any(String) }])
  })

  it('does nothing for an execution another tick has locked', async () => {
    dueIds = ['e1']
    locked = null
    expect(await startDueExecutions(new Date('2026-12-02T09:30:00Z'))).toMatchObject({ picked: 0, started: 0 })
    expect(h.startRun).not.toHaveBeenCalled()
    expect(sqlCalls('ROLLBACK')).toHaveLength(1)
    expect(h.release).toHaveBeenCalled()
  })

  it('fails an execution whose workflow is gone', async () => {
    dueIds = ['e1']
    locked = exec({ workflow_id: 'gone', inputs: [row()], total: 1 })
    await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sqlCalls("UPDATE workflow_executions SET status = 'failed'")[0][1][1]).toContain('archived')
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('a repeat inserts the next occurrence when everyone has started, from the first execution', async () => {
    dueIds = ['e1']
    locked = exec({ inputs: [row()], total: 1, repeat: 'weekly', parent_id: 'root', scheduled_at: new Date('2026-12-02T09:00:00Z') })
    await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    const ins = sqlCalls('INSERT INTO workflow_executions')[0][1]
    expect(ins[0]).toBe('w1')
    expect((ins[6] as Date).toISOString()).toBe('2026-12-09T09:00:00.000Z')
    expect(ins[7]).toBe('weekly')
    expect(ins[8]).toBe('root')
    expect(JSON.parse(ins[4])).toEqual([row()])
    expect(ins[10]).toBe(false)
  })

  it('a repeat of a dry execution stays dry', async () => {
    dueIds = ['e1']
    locked = exec({ inputs: [row()], total: 1, repeat: 'daily', dry: true })
    await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sqlCalls('INSERT INTO workflow_executions')[0][1][10]).toBe(true)
  })

  it('a daily repeat points at the execution itself when it is the first, skips a past slot, and does not repeat twice', async () => {
    dueIds = ['e1']
    locked = exec({ inputs: [row()], total: 1, repeat: 'daily', scheduled_at: new Date('2026-11-30T09:00:00Z') })
    await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    let ins = sqlCalls('INSERT INTO workflow_executions')[0][1]
    expect((ins[6] as Date).toISOString()).toBe('2026-12-03T09:00:00.000Z')
    expect(ins[8]).toBe('e1')
    h.query.mockClear()
    h.query.mockImplementation(async (s: string) => {
      if (s.includes('FOR NO KEY UPDATE SKIP LOCKED')) return { rows: [locked] }
      if (s.startsWith('SELECT id FROM workflow_executions WHERE status IN')) return { rows: [{ id: 'e1' }] }
      if (s.startsWith('SELECT 1 FROM workflow_executions WHERE parent_id')) return { rows: [{}] }
      return { rows: [] }
    })
    await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(0)
  })

  it('no repeat, no next occurrence', async () => {
    dueIds = ['e1']
    locked = exec({ inputs: [row()], total: 1 })
    await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(0)
  })

  it('completes running executions that have no open run', async () => {
    completedRows = [{ id: 'e7', workflow_id: 'w1' }]
    const sum = await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sum.completed).toBe(1)
    expect(String(sqlCalls("UPDATE workflow_executions e SET status = 'completed'")[0][0])).toContain("r.status IN ('running', 'waiting')")
    expect(h.event).toHaveBeenCalledWith(null, 'execution_completed', expect.objectContaining({ data: { executionId: 'e7', workflowId: 'w1' } }))
  })

  it('one failing execution does not stop the next', async () => {
    dueIds = ['e1', 'e2']
    locked = exec({ inputs: [row()], total: 1 })
    let calls = 0
    const base = h.query.getMockImplementation()!
    h.query.mockImplementation(async (s: string, p?: unknown[]) => {
      if (s.includes('FOR NO KEY UPDATE SKIP LOCKED') && calls++ === 0) throw new Error('lock timeout')
      return base(s, p)
    })
    const sum = await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sum).toMatchObject({ failed: 1, picked: 1 })
  })
})

describe('reading', () => {
  it('lists newest first with the filters', async () => {
    const out = await listExecutions({ workflowId: 'w1', status: 'running', before: '2026-12-02T00:00:00Z', limit: 999 })
    expect(out[0]).toMatchObject({ id: 'e1', workflowId: 'w1', workflowName: 'Showcase', version: 2, mode: 'production', status: 'scheduled', source: { kind: 'rows' }, repeat: null, createdBy: 'admin:a1' })
    const [sql, params] = sqlCalls('SELECT e.*')[0]
    expect(sql).toContain('ORDER BY e.created_at DESC')
    expect(sql).toContain('LIMIT 200')
    expect(params[0]).toBe('w1')
    expect(params[1]).toBe('running')
  })

  it('shows a list source with its name', async () => {
    execRow = { ...execRow, source: { kind: 'list', listId: 'L1' }, list_name: 'Jaipur sweets' }
    expect((await listExecutions())[0].source).toEqual({ kind: 'list', listId: 'L1', listName: 'Jaipur sweets' })
  })

  it('returns an execution with its runs (filtered by the execution), refreshing a finished one first', async () => {
    h.listRuns.mockResolvedValue([{ id: 'r1' }])
    const out = await getExecution('e1')
    expect(out).toMatchObject({ execution: { id: 'e1' }, runs: [{ id: 'r1' }], runsTotal: 0 })
    expect(h.listRuns).toHaveBeenCalledWith('w1', { executionId: 'e1', limit: 200 })
    expect(sqlCalls("UPDATE workflow_executions e SET status = 'completed'")).toHaveLength(1)
  })

  it('null for an unknown execution', async () => {
    h.query.mockImplementation(async () => ({ rows: [] }))
    expect(await getExecution('nope')).toBeNull()
  })
})

describe('againExecution', () => {
  it('404 when missing', async () => {
    await expect(againExecution('nope', actor)).rejects.toMatchObject({ status: 404 })
  })

  it('creates the same execution again from the stored rows, keeping dry and mode, with no repeat', async () => {
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith('SELECT workflow_id, mode')) return { rows: [{ workflow_id: 'w1', mode: 'test', dry: true, source: { kind: 'rows' }, inputs: [row()] }] }
      if (s.startsWith('INSERT INTO workflow_executions')) return { rows: [{ id: 'e-new' }] }
      if (s.startsWith('SELECT e.*')) return { rows: [execRow] }
      return { rows: [] }
    })
    await againExecution('e1', actor)
    const ins = sqlCalls('INSERT INTO workflow_executions')[0][1]
    expect(ins[2]).toBe('test')
    expect(JSON.parse(ins[4])).toEqual([coerced()])
    expect(ins[7]).toBeNull()
    expect(ins[9]).toBe(true)
  })

  it('a test of a draft goes again on the draft; a list goes again with its mapping', async () => {
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith('SELECT workflow_id, mode')) return { rows: [{ workflow_id: 'w1', mode: 'test', dry: true, source: { kind: 'rows' }, inputs: [coerced()], version: -2 }] }
      if (s.startsWith('INSERT INTO workflow_executions')) return { rows: [{ id: 'e-new' }] }
      if (s.startsWith('SELECT e.*')) return { rows: [execRow] }
      return { rows: [] }
    })
    await againExecution('e1', actor)
    expect(h.snapshot).toHaveBeenCalledTimes(1)
    h.getList.mockResolvedValue({ id: 'L1', mapping: {} })
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith('SELECT workflow_id, mode')) return { rows: [{ workflow_id: 'w1', mode: 'production', dry: false, source: { kind: 'list', listId: 'L1', mapping: { city: 'town' } }, inputs: [], version: 1 }] }
      if (s.startsWith('SELECT count(*)')) return { rows: [{ n: 4 }] }
      if (s.startsWith('INSERT INTO workflow_executions')) return { rows: [{ id: 'e-new' }] }
      if (s.startsWith('SELECT e.*')) return { rows: [execRow] }
      return { rows: [] }
    })
    await againExecution('e1', actor)
    expect(h.snapshot).toHaveBeenCalledTimes(1)
    expect(sqlCalls('INSERT INTO workflow_executions').at(-1)![1][3]).toBe(JSON.stringify({ kind: 'list', listId: 'L1', mapping: { city: 'town' } }))
  })

  it('a list source goes again as the list', async () => {
    h.getList.mockResolvedValue({ id: 'L1', mapping: {} })
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith('SELECT workflow_id, mode')) return { rows: [{ workflow_id: 'w1', mode: 'production', dry: false, source: { kind: 'list', listId: 'L1' }, inputs: [] }] }
      if (s.startsWith('SELECT count(*)')) return { rows: [{ n: 4 }] }
      if (s.startsWith('INSERT INTO workflow_executions')) return { rows: [{ id: 'e-new' }] }
      if (s.startsWith('SELECT e.*')) return { rows: [execRow] }
      return { rows: [] }
    })
    await againExecution('e1', actor)
    expect(sqlCalls('INSERT INTO workflow_executions')[0][1][3]).toBe(JSON.stringify({ kind: 'list', listId: 'L1' }))
  })
})

describe('cancelExecution', () => {
  it('cancels the open runs, marks it cancelled, stops its repeat and the series', async () => {
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith("UPDATE workflow_executions SET status = 'cancelled', repeat = NULL, finished_at = now() WHERE id")) return { rows: [{ id: 'e1', workflow_id: 'w1', parent_id: 'root' }] }
      if (s.startsWith('SELECT id FROM workflow_runs')) return { rows: [{ id: 'r1' }, { id: 'r2' }] }
      if (s.startsWith('SELECT e.*')) return { rows: [{ ...execRow, status: 'cancelled' }] }
      return { rows: [] }
    })
    const out = await cancelExecution('e1', actor)
    expect(out).toMatchObject({ id: 'e1', status: 'cancelled' })
    expect(h.cancelRun).toHaveBeenCalledTimes(2)
    expect(h.cancelRun).toHaveBeenCalledWith('r1', actor)
    const series = sqlCalls("UPDATE workflow_executions SET status = 'cancelled', repeat = NULL, finished_at = now() WHERE status = 'scheduled'")[0]
    expect(series[1]).toEqual(['e1', 'root'])
    expect(h.event).toHaveBeenCalledWith(null, 'execution_cancelled', expect.objectContaining({ actor: 'admin:a1' }))
  })

  it('null when it was already over', async () => {
    h.query.mockImplementation(async () => ({ rows: [] }))
    expect(await cancelExecution('e1', actor)).toBeNull()
    expect(h.cancelRun).not.toHaveBeenCalled()
  })
})

describe('deleteExecution', () => {
  it('cancels it, then deletes its runs, the series occurrences not started and the execution', async () => {
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith('SELECT 1 FROM workflow_executions')) return { rows: [{ x: 1 }] }
      if (s.startsWith("UPDATE workflow_executions SET status = 'cancelled', repeat = NULL, finished_at = now() WHERE id")) return { rows: [{ id: 'e1', workflow_id: 'w1', parent_id: 'root' }] }
      if (s.startsWith('SELECT id FROM workflow_runs')) return { rows: [{ id: 'r1' }] }
      if (s.startsWith('SELECT e.*')) return { rows: [{ ...execRow, status: 'cancelled' }] }
      if (s.startsWith('SELECT id, workflow_id, parent_id FROM workflow_executions')) return { rows: [{ id: 'e1', workflow_id: 'w1', parent_id: 'root' }] }
      if (s.startsWith('WITH gone AS (DELETE FROM workflow_runs')) return { rows: [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }] }
      if (s.startsWith('DELETE FROM workflow_executions WHERE id <>')) return { rows: [], rowCount: 2 }
      if (s.startsWith('DELETE FROM workflow_executions WHERE id = $1')) return { rows: [], rowCount: 1 }
      return { rows: [] }
    })
    expect(await deleteExecution('e1', actor)).toEqual({ runs: 3, occurrences: 2 })
    expect(h.cancelRun).toHaveBeenCalledWith('r1', actor)
    expect(sqlCalls('WITH gone AS (DELETE FROM workflow_runs WHERE execution_id = $1')[0][1]).toEqual(['e1'])
    expect(sqlCalls('DELETE FROM workflow_executions WHERE id <>')[0][1]).toEqual(['e1', 'root'])
    expect(sqlCalls('DELETE FROM workflow_executions WHERE id = $1')[0][1]).toEqual(['e1'])
    expect(sqlCalls('COMMIT')).toHaveLength(1)
    expect(h.release).toHaveBeenCalled()
    expect(h.event).toHaveBeenCalledWith(null, 'execution_deleted', expect.objectContaining({ actor: 'admin:a1', data: expect.objectContaining({ executionId: 'e1', runs: 3, occurrences: 2 }) }))
  })

  it('null when there is no such execution, and nothing is deleted', async () => {
    h.query.mockImplementation(async () => ({ rows: [] }))
    expect(await deleteExecution('e1', actor)).toBeNull()
    expect(sqlCalls('DELETE')).toHaveLength(0)
    expect(h.cancelRun).not.toHaveBeenCalled()
  })
})
