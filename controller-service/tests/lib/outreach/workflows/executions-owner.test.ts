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
}))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query, connect: async () => ({ query: h.query, release: h.release }) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/lists', () => ({ getList: (...a: unknown[]) => h.getList(...a) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({
  requiredRunInputs: (...a: unknown[]) => h.required(...a),
  startRun: (...a: unknown[]) => h.startRun(...a),
  upsertWorkflowContact: (...a: unknown[]) => h.upsert(...a),
  listRuns: vi.fn(async () => []),
  cancelRun: vi.fn(),
  stopped: async () => false,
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

import { createExecution, ExecutionInputError, startDueExecutions } from '@controller/lib/outreach/workflows/executions'

const actor = { id: 'a1', label: 'admin:a1' }
// An owner workflow's subject is a store (and optionally an owner): no phone, no business fields.
const FIELDS = [
  { path: 'tenant', label: 'Store (slug or id)', required: true, source: 'trigger' },
  { path: 'owner', label: 'Owner', required: false, source: 'trigger' },
]
const sqlCalls = (prefix: string) => h.query.mock.calls.filter(c => String(c[0]).trimStart().startsWith(prefix))
let locked: any
let page: { id: string; extra: unknown }[]
const exec = (over: Record<string, unknown> = {}) => ({
  id: 'e1', workflow_id: 'w1', version_id: 'v1', mode: 'production', status: 'scheduled', source: { kind: 'rows' }, inputs: [], total: 0, started: 0, cursor: null,
  scheduled_at: new Date('2026-12-02T09:00:00Z'), repeat: null, parent_id: null, error: null, created_by: 'admin:a1', created_at: new Date('2026-12-02T08:00:00Z'), started_at: null, finished_at: null, ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.workflows.clear()
  h.workflows.set('w1', { id: 'w1', scope: 'outreach', audience: 'owner', status: 'draft', current_version_id: 'v1' })
  h.required.mockResolvedValue({ fields: FIELDS })
  h.getList.mockResolvedValue(null)
  h.startRun.mockResolvedValue({ run: { id: 'r' } })
  h.upsert.mockImplementation(async (_a: string, i: { extra: { tenant: string } }) => ({ id: `c-${i.extra.tenant}` }))
  page = []
  locked = exec()
  h.query.mockImplementation(async (sql: string) => {
    const s = sql.trimStart()
    if (s.startsWith('INSERT INTO workflow_executions')) return { rows: [{ id: 'e-new' }] }
    if (s.includes('FOR NO KEY UPDATE SKIP LOCKED')) return { rows: locked ? [locked] : [] }
    if (s.startsWith('SELECT id, extra FROM outreach_contacts')) return { rows: page }
    if (s.startsWith('SELECT id, tenant_id FROM outreach_contacts')) return { rows: page.map(p => ({ id: p.id, tenant_id: `tenant-of-${p.id}` })) }
    if (s.startsWith('SELECT id FROM workflow_executions WHERE status IN')) return { rows: [{ id: 'e1' }] }
    if (s.startsWith('SELECT count(*)::int AS n FROM outreach_contacts')) return { rows: [{ n: 3 }] }
    if (s.startsWith('SELECT e.*')) return { rows: [{ ...exec(), workflow_name: 'Trial', version_number: 1, list_name: null, counts: {} }] }
    return { rows: [] }
  })
})

describe('an execution of an owner workflow: rows', () => {
  it('needs only the store on each row: no phone, business or source', async () => {
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [{ tenant: 'asha-saris', owner: 'asha@example.com' }, { tenant: 'ravi-sweets' }] } }, actor)
    expect(JSON.parse(sqlCalls('INSERT INTO workflow_executions')[0][1][4])).toEqual([{ tenant: 'asha-saris', owner: 'asha@example.com' }, { tenant: 'ravi-sweets' }])
  })

  it('names the store as missing on a row without one', async () => {
    const err = await createExecution({ workflowId: 'w1', mode: 'test', source: { kind: 'rows', rows: [{ tenant: 'asha-saris' }, { owner: 'asha@example.com' }] } }, actor).catch(e => e)
    expect(err).toBeInstanceOf(ExecutionInputError)
    expect(err.rows).toEqual([{ row: 1, missing: ['tenant'] }])
    expect(err.message).toContain('Store (slug or id)')
    expect(sqlCalls('INSERT INTO workflow_executions')).toHaveLength(0)
  })

  it("resolves each row to an owner contact (store and owner in the row's extra) and keeps them as trigger data", async () => {
    locked = exec({ inputs: [{ tenant: 'asha-saris', owner: 'asha@example.com' }, { tenant: 'ravi-sweets' }], total: 2 })
    const base = h.query.getMockImplementation()!
    h.query.mockImplementation(async (sql: string) => (sql.includes('FOR NO KEY UPDATE SKIP LOCKED') ? { rows: [locked] } : base(sql)))
    await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(h.upsert).toHaveBeenNthCalledWith(1, 'owner', { phone: '', name: null, businessName: null, extra: { tenant: 'asha-saris', owner: 'asha@example.com' } })
    expect(h.upsert).toHaveBeenNthCalledWith(2, 'owner', { phone: '', name: null, businessName: null, extra: { tenant: 'ravi-sweets' } })
    expect(h.startRun.mock.calls[0][0]).toMatchObject({ subject: { type: 'contact', id: 'c-asha-saris' }, triggerData: { tenant: 'asha-saris', owner: 'asha@example.com' }, executionId: 'e1' })
    expect(h.startRun.mock.calls[1][0]).toMatchObject({ subject: { type: 'contact', id: 'c-ravi-sweets' }, triggerData: { tenant: 'ravi-sweets' } })
  })

  it('a row whose owner cannot be resolved is skipped, not failed', async () => {
    locked = exec({ inputs: [{ tenant: 'ghost' }, { tenant: 'ravi-sweets' }], total: 2 })
    const base = h.query.getMockImplementation()!
    h.query.mockImplementation(async (sql: string) => (sql.includes('FOR NO KEY UPDATE SKIP LOCKED') ? { rows: [locked] } : base(sql)))
    h.upsert.mockRejectedValueOnce(new Error('No store matches that slug or id')).mockResolvedValueOnce({ id: 'c-ravi' })
    const sum = await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sum).toMatchObject({ picked: 1, started: 1, skipped: 1, failed: 0 })
  })
})

describe('an execution of an owner workflow: a list', () => {
  it("is covered by the list's owner contacts without store or owner columns", async () => {
    h.getList.mockResolvedValue({ id: 'L1', mapping: {} })
    await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'L1' } }, actor)
    expect(JSON.parse(sqlCalls('INSERT INTO workflow_executions')[0][1][3])).toEqual({ kind: 'list', listId: 'L1' })
  })

  it('a lead workflow still needs its columns (the owner relief is for owner workflows only)', async () => {
    h.workflows.set('w1', { id: 'w1', scope: 'outreach', audience: 'lead', status: 'draft', current_version_id: 'v1' })
    h.getList.mockResolvedValue({ id: 'L1', mapping: {} })
    const err = await createExecution({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'L1' } }, actor).catch(e => e)
    expect(err.missing).toEqual(['tenant'])
  })

  it("starts a run per owner contact with the contact's store as the trigger's tenant", async () => {
    locked = exec({ source: { kind: 'list', listId: 'L1' }, total: 2 })
    page = [{ id: 'k1', extra: {} }, { id: 'k2', extra: { plan: 'growth' } }]
    await startDueExecutions(new Date('2026-12-02T09:30:00Z'))
    expect(sqlCalls('SELECT id, tenant_id FROM outreach_contacts')).toHaveLength(1)
    expect(h.startRun.mock.calls[0][0]).toMatchObject({ subject: { id: 'k1' }, triggerData: { tenant: 'tenant-of-k1', listId: 'L1' } })
    expect(h.startRun.mock.calls[1][0]).toMatchObject({ subject: { id: 'k2' }, triggerData: { plan: 'growth', tenant: 'tenant-of-k2', listId: 'L1' } })
  })
})
