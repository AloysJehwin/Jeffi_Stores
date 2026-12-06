// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  query: vi.fn(),
  workflows: new Map<string, any>(),
  versions: new Map<string, any>(),
  getContact: vi.fn(),
  state: vi.fn(),
  advance: vi.fn(),
  cancelJob: vi.fn(),
  targets: [] as { id: string; failed_node: string | null }[],
  runs: new Map<string, any>(),
}))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: (...a: unknown[]) => h.getContact(...a) }))
vi.mock('@controller/lib/outreach/lists', () => ({ getList: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({ validateRow: vi.fn() }))
// The calling window constants are read at import by the outreach worker, which the re-run path can load.
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: (...a: unknown[]) => h.state(...a), WINDOW_MIN: '09:30', WINDOW_MAX: '20:30' }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: vi.fn(async () => false), suppressedAmong: async () => new Set() }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ maskPhone: (p: string) => `••••${String(p).slice(-4)}` }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ cancelJob: (...a: unknown[]) => h.cancelJob(...a), contactProgram: () => 'store', SHOWCASE_PROGRAM: 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ advanceRun: (...a: unknown[]) => h.advance(...a), emitWorkflowEvent: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { WorkflowError, getWorkflowRow: async (id: string) => h.workflows.get(id) ?? null, getVersion: async (id: string) => h.versions.get(id) ?? null }
})

import { bulkRunAction, MAX_BULK_RUNS, previewBulkRuns, setRunAnnotation, topFailures, getRunExtras } from '@controller/lib/outreach/workflows/runs'

const actor = { id: 'a1', label: 'admin:a1' }
const graph = { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }, { id: 'wa', type: 'message.whatsapp', config: {}, position: { x: 0, y: 0 } }], edges: [] }
const runRow = (id: string, over: Record<string, unknown> = {}) => ({
  id, workflow_id: 'w1', version_id: 'v-orig', subject_type: 'contact', subject_id: 'c1', status: 'failed', context: { trigger: { kind: 'trigger.manual', data: { a: 1 } }, vars: { v: 1 }, nodes: {} },
  source: 'manual', steps: 2, started_at: new Date(), updated_at: new Date(), finished_at: new Date(), is_test: false, is_dry: false, ...over,
})
const inserts = () => h.query.mock.calls.filter(c => String(c[0]).includes('INSERT INTO workflow_runs'))

beforeEach(() => {
  vi.clearAllMocks()
  h.workflows.clear()
  h.versions.clear()
  h.runs.clear()
  h.targets = []
  h.workflows.set('w1', { id: 'w1', scope: 'outreach', audience: 'lead', status: 'active', current_version_id: 'v-latest' })
  h.versions.set('v-orig', { id: 'v-orig', workflow_id: 'w1', version: 1, graph })
  h.versions.set('v-latest', { id: 'v-latest', workflow_id: 'w1', version: 2, graph })
  h.getContact.mockResolvedValue({ id: 'c1', phone: '+919876543210', kind: 'lead', status: 'new', opted_out_at: null })
  h.state.mockResolvedValue({ enabled: true, test_numbers: [] })
  h.advance.mockResolvedValue(undefined)
  h.query.mockImplementation(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('AS failed_node')) return { rows: h.targets }
    if (sql.startsWith('SELECT * FROM workflow_runs WHERE id = $1')) return { rows: [h.runs.get(String(params[0])) ?? runRow(String(params[0]))] }
    if (sql.includes('INSERT INTO workflow_runs')) return { rows: [runRow('new-' + inserts().length, { status: 'running' })] }
    if (sql.includes('UPDATE workflow_runs SET status')) return { rows: [runRow(String(params[0]), { status: 'cancelled' })] }
    return { rows: [] }
  })
})

describe('bulk run actions', () => {
  it('caps at 500 runs and says so', async () => {
    h.targets = Array.from({ length: MAX_BULK_RUNS + 1 }, (_, i) => ({ id: `r${i}`, failed_node: 'wa' }))
    expect(await previewBulkRuns({ status: 'failed' }, { kind: 'rerun' })).toEqual({ count: 500, capped: true })
    const res = await bulkRunAction({ status: 'failed' }, { kind: 'rerun' }, actor)
    expect(res).toMatchObject({ count: 500, capped: true, done: 500, failed: [] })
    expect(inserts()).toHaveLength(500)
    const select = h.query.mock.calls.find(c => String(c[0]).includes('AS failed_node'))![0] as string
    expect(select).toContain('LIMIT 501')
  }, 30_000) // 500 runs; slow under a loaded full suite

  it('re-runs from the failed node on the original version', async () => {
    h.targets = [{ id: 'r1', failed_node: 'wa' }]
    const res = await bulkRunAction({ workflowId: 'w1', failedNode: 'wa' }, { kind: 'rerun' }, actor)
    expect(res.done).toBe(1)
    const p = inserts()[0][1] as unknown[]
    expect(p[1]).toBe('v-orig')
    expect(p[3]).toBe('wa')
    expect(p[9]).toBe('r1')
  })

  it('keeps a re-run of a dry run dry', async () => {
    h.targets = [{ id: 'r1', failed_node: 'wa' }, { id: 'r2', failed_node: 'wa' }]
    h.runs.set('r1', runRow('r1', { is_dry: true }))
    await bulkRunAction({}, { kind: 'rerun' }, actor)
    const dryOf = (of: string) => (inserts().map(c => c[1] as unknown[]).find(p => p[9] === of) ?? [])[10]
    expect(dryOf('r1')).toBe(true)
    expect(dryOf('r2')).toBe(false)
  })

  it('re-runs on the latest published version when asked', async () => {
    h.targets = [{ id: 'r1', failed_node: 'wa' }]
    await bulkRunAction({}, { kind: 'rerun', version: 'latest' }, actor)
    expect((inserts()[0][1] as unknown[])[1]).toBe('v-latest')
  })

  it('starts from the trigger when the run has no failed step, and reports what could not be re-run', async () => {
    h.targets = [{ id: 'r1', failed_node: null }, { id: 'r2', failed_node: 'gone' }, { id: 'r3', failed_node: 'wa' }]
    h.runs.set('r3', runRow('r3', { subject_type: 'order', subject_id: 'o9' }))
    const res = await bulkRunAction({}, { kind: 'rerun' }, actor)
    expect((inserts()[0][1] as unknown[])[3]).toBe('t')
    expect(res.done).toBe(1)
    expect(res.failed.map(f => f.runId).sort()).toEqual(['r2', 'r3'])
  })

  it('only takes failed runs that were not re-run, and open runs to cancel', async () => {
    await previewBulkRuns({}, { kind: 'rerun' })
    expect(String(h.query.mock.calls[0][0])).toContain(`r.status = 'failed'`)
    expect(String(h.query.mock.calls[0][0])).toContain('NOT EXISTS')
    h.query.mockClear()
    await previewBulkRuns({}, { kind: 'cancel' })
    expect(String(h.query.mock.calls[0][0])).toContain(`r.status IN ('running', 'waiting')`)
  })

  it('cancels open runs through cancelRun', async () => {
    h.targets = [{ id: 'r1', failed_node: null }, { id: 'r2', failed_node: null }]
    const res = await bulkRunAction({ status: 'waiting' }, { kind: 'cancel' }, actor)
    expect(res).toMatchObject({ count: 2, done: 2 })
    expect(h.query.mock.calls.filter(c => String(c[0]).includes(`SET status = 'cancelled'`))).toHaveLength(2)
  })

  it('counts a run that is no longer open as failed to cancel', async () => {
    h.targets = [{ id: 'r1', failed_node: null }]
    h.query.mockImplementation(async (sql: string) => (sql.includes('AS failed_node') ? { rows: h.targets } : { rows: [] }))
    const res = await bulkRunAction({}, { kind: 'cancel' }, actor)
    expect(res).toMatchObject({ done: 0, failed: [{ runId: 'r1', reason: 'not_open' }] })
  })
})

describe('run filters', () => {
  it('turns tag, meta, node, dry and failure filters into SQL', async () => {
    await previewBulkRuns({ tag: 'Refund', metaKey: 'order', metaValue: 'A-1', node: 'wa', dry: false, failedNode: 'wa', errorCode: 'wa_send_failed' }, { kind: 'cancel' })
    const [sql, params] = h.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain(`r.annotation->'tags' @>`)
    expect(sql).toContain('r.meta @>')
    expect(sql).toContain('r.is_dry =')
    expect(sql).toContain(`split_part(r.error, ':', 1) =`)
    expect(params).toContain(JSON.stringify(['refund']))
    expect(params).toContain(JSON.stringify({ order: 'A-1' }))
  })

  it('a meta key without a value asks only that the key exists', async () => {
    await previewBulkRuns({ metaKey: 'order' }, { kind: 'cancel' })
    expect(String(h.query.mock.calls[0][0])).toContain('jsonb_exists(r.meta,')
  })
})

describe('annotations', () => {
  it('stores a trimmed note and normalised tags, and clears when both are empty', async () => {
    h.query.mockResolvedValue({ rows: [{ id: 'r1' }] })
    const a = await setRunAnnotation('r1', { note: '  call back  ', tags: [' Refund ', 'refund', 'VIP'] }, actor)
    expect(a).toMatchObject({ note: 'call back', tags: ['refund', 'vip'], by: 'admin:a1' })
    expect(JSON.parse(h.query.mock.calls[0][1][1])).toMatchObject({ note: 'call back', tags: ['refund', 'vip'] })
    expect(await setRunAnnotation('r1', { note: ' ', tags: [] }, actor)).toBeNull()
    expect(h.query.mock.calls[1][1][1]).toBeNull()
  })

  it('refuses a bad or too many tags and a missing run', async () => {
    await expect(setRunAnnotation('r1', { tags: ['bad/tag'] }, actor)).rejects.toMatchObject({ status: 400 })
    await expect(setRunAnnotation('r1', { tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }, actor)).rejects.toMatchObject({ status: 400 })
    h.query.mockResolvedValue({ rows: [] })
    await expect(setRunAnnotation('r1', { note: 'x' }, actor)).rejects.toMatchObject({ status: 404 })
  })
})

describe('run extras and top failures', () => {
  it('returns the annotation, meta, masked events and branches with their steps', async () => {
    h.query.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT annotation, meta')) return { rows: [{ annotation: { note: 'n', by: 'x', at: 'y' }, meta: { order: 'A-1' } }] }
      if (sql.includes('FROM workflow_events')) return { rows: [{ id: 5, kind: 'whatsapp.reply', status: 'delivered', attempts: 1, created_at: new Date(), delivered_at: null, data: { from: '919876543210', text: 'hi' } }] }
      if (sql.includes('FROM workflow_run_branches')) return { rows: [{ id: 'b1', parent_branch_id: null, fork_node_id: 'p', exit: 'a', node_id: 'm', status: 'running', created_at: new Date(), finished_at: null }] }
      if (sql.includes('FROM workflow_steps')) return { rows: [{ branch_id: 'b1', node_id: 'wa', status: 'ok' }] }
      return { rows: [] }
    })
    const x = await getRunExtras('r1')
    expect(x!.meta).toEqual({ order: 'A-1' })
    expect(x!.events[0]).toMatchObject({ id: '5', kind: 'whatsapp.reply', data: { from: '••••3210', text: 'hi' } })
    expect(x!.branches[0].steps).toEqual([{ node_id: 'wa', status: 'ok' }])
    h.query.mockResolvedValue({ rows: [] })
    expect(await getRunExtras('missing')).toBeNull()
  })

  it('groups failures for the period and ignores dry runs', async () => {
    h.query.mockResolvedValue({ rows: [{ workflow_id: 'w1', workflow_name: 'Intro', node_id: 'wa', node_type: 'message.whatsapp', code: 'wa_send_failed', n: 12, last_at: new Date() }] })
    const now = new Date('2026-12-04T10:00:00Z')
    const r = await topFailures('7d', { now })
    expect(r.since).toBe('2026-11-27T10:00:00.000Z')
    expect(r.groups).toEqual([expect.objectContaining({ workflowId: 'w1', nodeId: 'wa', code: 'wa_send_failed', count: 12 })])
    expect(String(h.query.mock.calls[0][0])).toContain('NOT r.is_dry')
  })
})
