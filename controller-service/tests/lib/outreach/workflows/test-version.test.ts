// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn(), wf: vi.fn(), validate: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ connect: async () => ({ query: h.query, release: h.release }) }) }))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({ TOOL_NAMES: ['sendSms'] }))
vi.mock('@controller/lib/outreach/workflows/validate', () => ({ validateGraph: (...a: unknown[]) => h.validate(...a) }))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400, public validation?: unknown) {
      super(message)
    }
  }
  return { WorkflowError, getWorkflowRow: (...a: unknown[]) => h.wf(...a) }
})

import { snapshotDraftForTest } from '@controller/lib/outreach/workflows/test-version'

const actor = { id: 'a1', label: 'admin:a1' }
const graph = { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }], edges: [] }
const OK = { ok: true, errors: [], warnings: [] }

beforeEach(() => {
  vi.clearAllMocks()
  h.wf.mockResolvedValue({ id: 'w1', draft_graph: graph })
  h.validate.mockReturnValue(OK)
  h.query.mockImplementation(async (sql: string) => (String(sql).includes('INSERT INTO workflow_versions') ? { rows: [{ id: 'v-neg', version: -3 }] } : { rows: [] }))
})

describe('snapshotDraftForTest', () => {
  it('freezes the draft as the next negative version, under an advisory lock in one transaction', async () => {
    expect(await snapshotDraftForTest('w1', actor)).toEqual({ versionId: 'v-neg', version: -3 })
    const sqls = h.query.mock.calls.map(c => String(c[0]).trim())
    expect(sqls[0]).toBe('BEGIN')
    expect(sqls[1]).toContain('pg_advisory_xact_lock')
    expect(h.query.mock.calls[1][1]).toEqual(['workflow-test-version:w1'])
    expect(sqls[2]).toContain('INSERT INTO workflow_versions')
    expect(sqls[2]).toContain('MIN(version) FILTER (WHERE version < 0)')
    expect(sqls[2]).toContain('- 1')
    expect(h.query.mock.calls[2][1]).toEqual(['w1', JSON.stringify(graph), JSON.stringify(OK), 'a1'])
    expect(sqls[3]).toBe('COMMIT')
    expect(h.release).toHaveBeenCalledTimes(1)
    expect(h.validate).toHaveBeenCalledWith(graph, { toolNames: ['sendSms'] })
  })

  it('refuses an invalid draft with 409 and the issues, writing nothing', async () => {
    const bad = { ok: false, errors: [{ nodeId: 't', message: 'no exit' }], warnings: [] }
    h.validate.mockReturnValue(bad)
    const err = await snapshotDraftForTest('w1', actor).catch(e => e)
    expect(err).toMatchObject({ status: 409, validation: bad })
    expect(h.query).not.toHaveBeenCalled()
  })

  it('404 for an unknown workflow', async () => {
    h.wf.mockResolvedValue(null)
    await expect(snapshotDraftForTest('nope', actor)).rejects.toMatchObject({ status: 404 })
  })

  it('rolls back and releases when the insert fails', async () => {
    h.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO workflow_versions')) throw new Error('boom')
      return { rows: [] }
    })
    await expect(snapshotDraftForTest('w1', actor)).rejects.toThrow('boom')
    expect(h.query.mock.calls.map(c => String(c[0]).trim()).at(-1)).toBe('ROLLBACK')
    expect(h.release).toHaveBeenCalledTimes(1)
  })
})
