// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  advanceRun: vi.fn(async (..._a: unknown[]) => ({ status: 'running' })),
  query: vi.fn(),
  release: vi.fn(),
  workflows: new Map<string, any>(),
  getList: vi.fn(),
  required: vi.fn(),
  startRun: vi.fn(),
  upsert: vi.fn(),
  listRuns: vi.fn(),
  cancelRun: vi.fn(),
  event: vi.fn(),
  suppressed: vi.fn(async (..._a: unknown[]) => false),
}))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query, connect: async () => ({ query: h.query, release: h.release }) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: (...a: unknown[]) => h.event(...a) }))
vi.mock('@controller/lib/outreach/lists', () => ({ getList: (...a: unknown[]) => h.getList(...a) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({
  requiredRunInputs: (...a: unknown[]) => h.required(...a),
  startRun: (...a: unknown[]) => h.startRun(...a),
  upsertWorkflowContact: (...a: unknown[]) => h.upsert(...a),
  listRuns: (...a: unknown[]) => h.listRuns(...a),
  cancelRun: (...a: unknown[]) => h.cancelRun(...a),
  stopped: async (c: { opted_out_at?: unknown; status?: string; phone: string }) => !!c.opted_out_at || c.status === 'opted_out' || c.status === 'suppressed' || (await h.suppressed(c.phone)),
}))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ advanceRun: (...a: unknown[]) => h.advanceRun(...a) }))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { WorkflowError, getWorkflowRow: async (id: string) => h.workflows.get(id) ?? null }
})

import { againExecution, cancelExecution, createExecution, executionInputs, getExecution, listExecutions, startDueExecutions, ExecutionInputError } from '@controller/lib/outreach/workflows/executions'

const actor = { id: 'a1', label: 'admin:a1' }
const FIELDS = [
  { path: 'phone', label: 'Phone', required: true, source: 'contact' },
  { path: 'business_name', label: 'Business name', required: true, source: 'contact' },
  { path: 'city', label: 'City', required: true, source: 'contact' },
  { path: 'plan', label: 'plan', required: true, source: 'trigger' },
  { path: 'note', label: 'note', required: false, source: 'trigger' },
]
const row = (over: Record<string, unknown> = {}) => ({ phone: '9876543210', business_name: 'Acme', city: 'Pune', plan: 'pro', ...over })
const sqlCalls = (prefix: string) => h.query.mock.calls.filter(c => String(c[0]).trimStart().startsWith(prefix))

// What the fake DB answers.
let locked: any
let page: { id: string; extra: unknown }[]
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
  h.workflows.set('w1', { id: 'w1', scope: 'outreach', audience: 'lead', status: 'draft', current_version_id: 'v1' })
  h.required.mockResolvedValue({ fields: FIELDS })
  h.getList.mockResolvedValue(null)
  h.startRun.mockImplementation(async () => ({ run: { id: 'r' } }))
  h.upsert.mockImplementation(async (_a: string, i: { phone: string }) => ({ id: `c-${i.phone}` }))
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
    if (s.startsWith('SELECT id, extra FROM outreach_contacts')) return { rows: page }
    if (s.startsWith('SELECT count(*)::int AS n FROM outreach_contacts')) return { rows: [{ n: 120 }] }
    if (s.startsWith('SELECT id FROM workflow_executions WHERE status IN')) return { rows: dueIds.map(id => ({ id })) }
    if (s.startsWith("UPDATE workflow_executions e SET status = 'completed'")) return { rows: completedRows }
    if (s.startsWith('SELECT e.*')) return { rows: [execRow] }
    return { rows: [] }
  })
})

describe('executionInputs', () => {
  it('returns the required fields and the columns a list must cover', async () => {
    expect(await executionInputs('w1')).toEqual({ fields: FIELDS, listColumns: ['phone', 'business_name', 'city', 'plan'] })
  })
})

describe('createExecution: what is refused', () => {
  const rows = (n: number) => ({ kind: 'rows' as const, rows: Array.from({ length: n }, (_, i) => row({ phone: `98765432${String(10 + i)}` })) })

  it('needs a published workflow', async () => {
    await expect(createExecution({ workflowId: 'nope', mode: 'test', source: rows(1) }, actor)).rejects.toMatchObject({ status: 404 })
    h.workflows.set('w1', { id: 'w1', current_version_id: null })
    await expect(createExecution({ workflowId: 'w1', mode: 'test', source: rows(1) }, actor)).rejects.toMatchObject({ status: 409 })
  })

  it('a test takes 1 to 5 subjects', async () => {
    await expect(createExecution({ workflowId: 'w1', mode: 'test', source: rows(6) }, actor)).rejects.toBeInstanceOf(ExecutionInputError)
    await expect(createExecution({ workflowId: 'w1', mode: 'test', source: rows(0) }, actor)).rejects.toBeInstanceOf(ExecutionInputError)
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(0)
    await createExecution({ workflowId: 'w1', mode: 'test', source: rows(5) }, actor)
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

  it('names the missing fields per row, and a bad number', async () => {
    const err = await createExecution({ workflowId: 'w1', mode: 'test', source: { kind: 'rows', rows: [row(), row({ city: '', plan: undefined }), row({ phone: '123' })] } }, actor).catch(e => e)
    expect(err).toBeInstanceOf(ExecutionInputError)
    expect(err.status).toBe(400)
    expect(err.rows).toEqual([
      { row: 1, missing: ['city', 'plan'] },
      { row: 2, missing: [], error: 'Invalid phone number' },
    ])
    expect(err.missing).toEqual(['city', 'plan'])
    expect(err.message).toContain('Missing: City, plan')
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(0)
  })

  it('a bad number alone reads as "Row n: Invalid phone number"', async () => {
    const err = await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [row({ phone: '123' })] } }, actor).catch(e => e)
    expect(err.message).toBe('Row 1: Invalid phone number')
    expect(err.rows).toEqual([{ row: 0, missing: [], error: 'Invalid phone number' }])
  })

  it('validates a test before creating it: unusable rows, wrong audience, opted out; dry skips the opt-out check', async () => {
    h.upsert.mockRejectedValueOnce(new Error('Store not found'))
    let err = await createExecution({ workflowId: 'w1', mode: 'test', source: { kind: 'rows', rows: [row()] } }, actor).catch(e => e)
    expect(err).toBeInstanceOf(ExecutionInputError)
    expect(err.message).toBe('Row 1: Store not found')
    expect(err.rows).toEqual([{ row: 0, missing: [], error: 'Store not found' }])
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(0)
    h.upsert.mockResolvedValueOnce({ id: 'c1', kind: 'owner', phone: '9876543210' })
    err = await createExecution({ workflowId: 'w1', mode: 'test', source: { kind: 'rows', rows: [row()] } }, actor).catch(e => e)
    expect(err.rows[0].error).toContain('audience')
    h.upsert.mockResolvedValueOnce({ id: 'c1', status: 'opted_out', phone: '9876543210' })
    err = await createExecution({ workflowId: 'w1', mode: 'test', source: { kind: 'rows', rows: [row(), row({ phone: '9876543211' })] } }, actor).catch(e => e)
    expect(err.rows).toEqual([{ row: 0, missing: [], error: 'Opted out or suppressed' }])
    h.suppressed.mockResolvedValueOnce(true)
    err = await createExecution({ workflowId: 'w1', mode: 'test', source: { kind: 'rows', rows: [row()] } }, actor).catch(e => e)
    expect(err.rows[0].error).toContain('Opted out')
    h.upsert.mockResolvedValueOnce({ id: 'c1', status: 'opted_out', phone: '9876543210' })
    await createExecution({ workflowId: 'w1', mode: 'test', dry: true, source: { kind: 'rows', rows: [row()] } }, actor)
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(1)
  })

  it('a test never repeats', async () => {
    const err = await createExecution({ workflowId: 'w1', mode: 'test', source: { kind: 'rows', rows: [row()] }, schedule: { repeat: 'daily' } }, actor).catch(e => e)
    expect(err.message).toContain('A test runs once')
  })

  it('reads contact. and trigger.data. prefixed keys as the plain field', async () => {
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [{ phone: '9876543210', 'contact.business_name': 'Acme', 'contact.city': 'Pune', 'trigger.data.plan': 'pro' }] } }, actor)
    expect(JSON.parse(sqlCalls('INSERT INTO workflow_executions')[0][1][4])).toEqual([{ phone: '9876543210', business_name: 'Acme', city: 'Pune', plan: 'pro' }])
  })

  it('a list must cover every required column, and have contacts', async () => {
    h.getList.mockResolvedValue({ id: 'L1', mapping: { business_name: 'Name', city: 'City' } })
    const err = await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'L1' } }, actor).catch(e => e)
    expect(err.missing).toEqual(['plan'])
    h.getList.mockResolvedValue({ id: 'L1', mapping: { business_name: 'Name', city: 'City', plan: 'Plan' } })
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'L1' } }, actor)
    const ins = sqlCalls('INSERT INTO workflow_executions')[0][1]
    expect(ins[3]).toBe(JSON.stringify({ kind: 'list', listId: 'L1' }))
    expect(ins[5]).toBe(120)
    h.getList.mockResolvedValue(null)
    await expect(createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'L9' } }, actor)).rejects.toMatchObject({ status: 404 })
  })

  it('refuses a bad schedule', async () => {
    await expect(createExecution({ workflowId: 'w1', mode: 'production', source: rows(1), schedule: { at: 'tomorrow-ish' } }, actor)).rejects.toBeInstanceOf(ExecutionInputError)
    await expect(createExecution({ workflowId: 'w1', mode: 'production', source: rows(1), schedule: { repeat: 'hourly' as never } }, actor)).rejects.toBeInstanceOf(ExecutionInputError)
  })
})

describe('createExecution: starting', () => {
  it('a test due now starts in the request with advancing runs, contact fields to the contact and the rest as trigger data', async () => {
    locked = exec({ mode: 'test', id: 'e-new', total: 2, inputs: [row({ owner_name: 'Asha' }), row({ phone: '9876543211', note: 'x' })], scheduled_at: new Date(Date.now() - 1000) })
    const out = await createExecution({ workflowId: 'w1', mode: 'test', source: { kind: 'rows', rows: [row({ owner_name: 'Asha' }), row({ phone: '9876543211', note: 'x' })] } }, actor)
    expect(out).toMatchObject({ id: 'e1', workflowName: 'Showcase', version: 2, counts: { running: 1, waiting: 0 } })
    // Each row is resolved once when the test is checked, then again when it starts.
    expect(h.upsert).toHaveBeenCalledTimes(4)
    expect(h.upsert).toHaveBeenNthCalledWith(3, 'lead', { phone: '9876543210', name: 'Asha', businessName: 'Acme', extra: { city: 'Pune', plan: 'pro', owner_name: 'Asha' } })
    expect(h.startRun).toHaveBeenNthCalledWith(1, { workflowId: 'w1', subject: { type: 'contact', id: 'c-9876543210' }, source: 'manual', sourceRef: 'exec:e-new:0', triggerData: { plan: 'pro' }, advance: false, executionId: 'e-new', isTest: true, dry: false })
    expect(h.startRun.mock.calls[1][0]).toMatchObject({ sourceRef: 'exec:e-new:1', triggerData: { plan: 'pro', note: 'x' } })
    // Advanced after the batch commits, not under the execution's row lock.
    expect(h.advanceRun.mock.calls).toEqual([['r'], ['r']])
    const commit = h.query.mock.calls.findIndex(c => c[0] === 'COMMIT')
    expect(h.advanceRun.mock.invocationCallOrder[0]).toBeGreaterThan(h.query.mock.invocationCallOrder[commit])
    const upd = sqlCalls('UPDATE workflow_executions SET started')[0][1]
    expect(upd.slice(0, 5)).toEqual(['e-new', 2, 2, null, 'running'])
  })

  it('a test scheduled for later waits for the cron; a production one too', async () => {
    await createExecution({ workflowId: 'w1', mode: 'test', source: { kind: 'rows', rows: [row()] }, schedule: { at: new Date(Date.now() + 3600_000).toISOString() } }, actor)
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [row()] } }, actor)
    expect(h.startRun).not.toHaveBeenCalled()
    expect(sqlCalls('SELECT * FROM workflow_executions')).toHaveLength(0)
  })
})

describe('startDueExecutions', () => {
  it('creates a batch of 50 runs for a list and moves the cursor', async () => {
    dueIds = ['e1']
    locked = exec({ source: { kind: 'list', listId: 'L1' }, total: 120 })
    page = Array.from({ length: 50 }, (_, i) => ({ id: `id-${String(i).padStart(2, '0')}`, extra: { plan: 'pro' } }))
    const sum = await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sum).toMatchObject({ picked: 1, started: 50, skipped: 0 })
    const q = sqlCalls('SELECT id, extra FROM outreach_contacts')[0]
    expect(q[0]).toContain('LIMIT 50')
    expect(q[1]).toEqual(['L1', null])
    expect(h.startRun).toHaveBeenCalledTimes(50)
    expect(h.startRun.mock.calls[0][0]).toMatchObject({ sourceRef: 'exec:e1:0', triggerData: { plan: 'pro', listId: 'L1' }, advance: false, executionId: 'e1' })
    expect(h.startRun.mock.calls[49][0]).toMatchObject({ sourceRef: 'exec:e1:49' })
    expect(sqlCalls('UPDATE workflow_executions SET started')[0][1].slice(0, 5)).toEqual(['e1', 50, 120, 'id-49', 'starting'])
    expect(sqlCalls('COMMIT')).toHaveLength(1)
  })

  it('continues from the cursor and finishes with a short page, fixing the total to what was there', async () => {
    dueIds = ['e1']
    locked = exec({ status: 'starting', source: { kind: 'list', listId: 'L1' }, total: 120, started: 100, cursor: 'id-99' })
    page = Array.from({ length: 12 }, (_, i) => ({ id: `id-${100 + i}`, extra: null }))
    await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sqlCalls('SELECT id, extra FROM outreach_contacts')[0][1]).toEqual(['L1', 'id-99'])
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

  it('a row that cannot make a contact is skipped and the rest start', async () => {
    dueIds = ['e1']
    locked = exec({ inputs: [row(), row({ phone: '9876543211' })], total: 2 })
    h.upsert.mockRejectedValueOnce(new Error('on the DND registry'))
    const sum = await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sum).toMatchObject({ started: 1, skipped: 1 })
    expect(h.startRun).toHaveBeenCalledTimes(1)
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
    expect(JSON.parse(ins[4])).toEqual([row()])
    expect(ins[7]).toBeNull()
    expect(ins[9]).toBe(true)
  })

  it('a list source goes again as the list', async () => {
    h.getList.mockResolvedValue({ id: 'L1', mapping: { business_name: 'a', city: 'b', plan: 'c' } })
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
