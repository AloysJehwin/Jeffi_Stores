import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ startRun: vi.fn(), getRow: vi.fn(), getVersion: vi.fn(), global: vi.fn(), query: vi.fn(), bell: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/engine/state', () => ({ finish: vi.fn(), log: vi.fn(), runLog: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: (...a: unknown[]) => h.startRun(...a) }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ getWorkflowRow: (...a: unknown[]) => h.getRow(...a), getVersion: (...a: unknown[]) => h.getVersion(...a) }))
vi.mock('@controller/lib/outreach/workflows/retention', () => ({ getGlobalSettings: (...a: unknown[]) => h.global(...a) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: (...a: unknown[]) => h.bell(...a) }))

import { forgetGlobalFailureSettings, onFailure } from '@controller/lib/outreach/workflows/engine/failure'

const run = (over: Record<string, unknown> = {}) =>
  ({ id: 'r1', workflow_id: 'w1', version_id: 'v1', subject_type: 'none', subject_id: null, current_node_id: 'n2', error: 'provider down', outcome: null, source_ref: null, context: { trigger: { kind: 'trigger.manual', data: {} }, vars: {}, nodes: {} }, ...over }) as any

beforeEach(() => {
  vi.clearAllMocks()
  forgetGlobalFailureSettings()
  h.getRow.mockResolvedValue({ id: 'w1', name: 'Main', settings: {} })
  h.getVersion.mockResolvedValue({ graph: { nodes: [{ id: 'n2', type: 'http.request', label: 'Call CRM', config: {} }], edges: [] } })
  h.global.mockResolvedValue({ alertOnFailure: false, errorWorkflowId: null })
  h.query.mockResolvedValue({ rows: [{ node_id: 'n2', node_type: 'http.request', status: 'error', port: null, error: 'provider down' }, { node_id: 'n1', node_type: 'set', status: 'ok', port: 'out', error: null }] })
  h.startRun.mockResolvedValue({ run: { id: 'err-1' } })
})

describe('error workflow', () => {
  it('starts for a run with no contact, with the failed run, workflow, node, error and last steps', async () => {
    h.getRow.mockResolvedValue({ id: 'w1', name: 'Main', settings: { errorWorkflowId: 'e1' } })
    await onFailure(run())
    expect(h.startRun).toHaveBeenCalledTimes(1)
    const call = h.startRun.mock.calls[0][0]
    expect(call).toMatchObject({ workflowId: 'e1', subject: { type: 'none' }, sourceRef: 'error:r1', source: 'event' })
    expect(call.triggerData).toMatchObject({
      failedRun: { id: 'r1', url: '/workflows/runs/r1' },
      workflow: { id: 'w1', name: 'Main' },
      node: { id: 'n2', type: 'http.request', label: 'Call CRM' },
      error: 'provider down',
      failedRunId: 'r1',
    })
    expect(call.triggerData.lastSteps).toEqual([
      { nodeId: 'n1', type: 'set', status: 'ok', port: 'out', error: null },
      { nodeId: 'n2', type: 'http.request', status: 'error', port: null, error: 'provider down' },
    ])
  })

  it('uses the platform default when the workflow names none, and the workflow’s own over it', async () => {
    h.global.mockResolvedValue({ alertOnFailure: false, errorWorkflowId: 'g1' })
    await onFailure(run())
    expect(h.startRun.mock.calls[0][0].workflowId).toBe('g1')
    h.getRow.mockResolvedValue({ id: 'w1', name: 'Main', settings: { errorWorkflowId: 'e1' } })
    await onFailure(run())
    expect(h.startRun.mock.calls[1][0].workflowId).toBe('e1')
  })

  it('a skip that is not about the contact is not retried for no subject', async () => {
    h.global.mockResolvedValue({ alertOnFailure: false, errorWorkflowId: 'g1' })
    h.startRun.mockResolvedValueOnce({ skipped: 'not_published' })
    await onFailure(run({ subject_type: 'contact', subject_id: 'c1' }))
    expect(h.startRun).toHaveBeenCalledTimes(1)
  })

  it('does nothing when there is neither', async () => {
    await onFailure(run())
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('an error workflow’s own failure never starts another', async () => {
    h.global.mockResolvedValue({ alertOnFailure: false, errorWorkflowId: 'g1' })
    await onFailure(run({ source_ref: 'error:r0' }))
    await onFailure(run({ context: { trigger: { kind: 'trigger.error', data: {} }, vars: {}, nodes: {} } }))
    h.getRow.mockResolvedValue({ id: 'g1', name: 'Handler', settings: {} })
    await onFailure(run({ workflow_id: 'g1' }))
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('a contact run whose contact the error workflow refuses (opt-out) starts it for no subject', async () => {
    h.global.mockResolvedValue({ alertOnFailure: false, errorWorkflowId: 'g1' })
    h.startRun.mockResolvedValueOnce({ skipped: 'opted_out' })
    await onFailure(run({ subject_type: 'contact', subject_id: 'c1' }))
    expect(h.startRun).toHaveBeenCalledTimes(2)
    expect(h.startRun.mock.calls[0][0].subject).toEqual({ type: 'contact', id: 'c1' })
    expect(h.startRun.mock.calls[1][0].subject).toEqual({ type: 'none' })
  })
})
