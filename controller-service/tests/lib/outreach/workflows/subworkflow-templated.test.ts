import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ startRun: vi.fn(), contract: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: async () => ({ rows: [] }) }) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: (...a: unknown[]) => h.startRun(...a) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  at: (n: Date, m: number) => new Date(n.getTime() + m * 60_000),
  errText: (e: any) => String(e?.message || 'error'),
  minutesOf: (v: unknown, f: number) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : f),
}))
vi.mock('@controller/lib/outreach/workflows/nodes/callable', async () => {
  const real = await vi.importActual<typeof import('@controller/lib/outreach/workflows/nodes/callable')>('@controller/lib/outreach/workflows/nodes/callable')
  return { ...real, childContract: (...a: unknown[]) => h.contract(...a) }
})

import { flowSubworkflow } from '@controller/lib/outreach/workflows/nodes/flow'

// The inbound router hands a returning caller to the workflow the dialling node named: flow.subworkflow with
// workflowId '{{trigger.data.lastCall.callbackWorkflowId}}', not waited for.
const CHILD = '44444444-4444-4444-8444-444444444444'
const TEMPLATE = '{{trigger.data.lastCall.callbackWorkflowId}}'
const ctx = (workflowId: string, raw = TEMPLATE, extra: Record<string, unknown> = {}) =>
  ({
    config: { workflowId, inputs: { callId: 'in-1' }, wait: false, ...extra },
    node: { id: 'handover', config: { workflowId: raw } },
    now: new Date('2026-12-07T10:00:00.000Z'),
    run: { id: 'r1', steps: 2, source: 'event', subject_id: 'c1', context: { trigger: { data: { callId: 'in-1' } }, vars: {}, nodes: {} } },
    workflow: { id: 'router' },
    contact: { id: 'c1' },
  }) as any

beforeEach(() => {
  vi.clearAllMocks()
  h.contract.mockResolvedValue({ inputs: [{ name: 'callId', type: 'text', required: true }] })
  h.startRun.mockResolvedValue({ run: { id: 'child-1' } })
})

describe('flow.subworkflow with a templated workflow id', () => {
  it('starts the named callable workflow and advances it at once when not waited for', async () => {
    expect(await flowSubworkflow.execute(ctx(CHILD))).toEqual({ kind: 'next', port: 'completed', output: { runId: 'child-1', started: true } })
    expect(h.contract).toHaveBeenCalledWith(CHILD)
    expect(h.startRun.mock.calls[0][0]).toMatchObject({ workflowId: CHILD, subject: { type: 'contact', id: 'c1' }, triggerData: { callId: 'in-1', parentRunId: 'r1', _depth: 1 }, advance: true })
  })

  it('still leaves a waited-for child to the cron', async () => {
    await flowSubworkflow.execute(ctx(CHILD, TEMPLATE, { wait: true }))
    expect(h.startRun.mock.calls[0][0].advance).toBe(false)
  })

  it('fails on a value that is not a workflow id, before looking anything up', async () => {
    expect(await flowSubworkflow.execute(ctx('showcase-callback'))).toMatchObject({ port: 'failed', output: { error: 'bad_workflow_id' } })
    expect(await flowSubworkflow.execute(ctx(''))).toMatchObject({ port: 'failed', output: { error: 'no_workflow' } })
    expect(h.contract).not.toHaveBeenCalled()
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('fails when the id names no published callable workflow', async () => {
    h.contract.mockResolvedValue(null)
    expect(await flowSubworkflow.execute(ctx(CHILD))).toMatchObject({ port: 'failed', output: { error: 'not_callable' } })
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('keeps a picked workflow id as before: any trigger, any id', async () => {
    h.contract.mockResolvedValue(null)
    expect(await flowSubworkflow.execute(ctx('w2', 'w2'))).toMatchObject({ port: 'completed' })
    expect(h.startRun.mock.calls[0][0]).toMatchObject({ workflowId: 'w2', triggerData: { callId: 'in-1', parentRunId: 'r1', _depth: 1 } })
  })
})
