import { describe, it, expect, vi, beforeEach } from 'vitest'

// The Team step's task for somebody who opted out on the way there.
const h = vi.hoisted(() => ({ callTool: vi.fn(), bell: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  ASKED_TO_STOP: 'They asked not to be contacted again. ',
  callTool: (...a: unknown[]) => h.callTool(...a),
  errText: (e: any) => String(e?.message || 'error'),
  stopNote: (c: any) => (c.contact.opted_out_at ? 'They asked not to be contacted again. ' : ''),
}))
vi.mock('@controller/lib/outreach/workflows/nodes/channels', () => ({ notifyStaff: { execute: (c: any) => h.bell(c.config) } }))
vi.mock('@controller/lib/outreach/workflows/nodes/human-task', () => ({ humanTask: { execute: vi.fn() } }))
vi.mock('@controller/lib/outreach/workflows/nodes/people', () => ({ humanApproval: { execute: vi.fn() } }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase' }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: async () => ({ enabled: true, test_numbers: [] }) }))
vi.mock('@controller/lib/outreach/workflows/recipient', () => ({ recipientRefusal: async () => null }))

import { TOOL_ARGS_KEY } from '@controller/lib/outreach/workflows/expr'
import { team } from '@controller/lib/outreach/workflows/nodes/team-app'

const ctx = (scope: Record<string, unknown> = {}) =>
  ({ config: { operation: 'create_task', title: 'Call the shopper', details: 'Arrived broken' }, contact: { id: 'c1' }, run: { id: 'r1' }, node: { id: 'n' }, scope, allowedTools: [] }) as any

beforeEach(() => {
  vi.clearAllMocks()
  h.bell.mockResolvedValue({ kind: 'next', port: 'ok', output: { ok: true } })
})

describe('team: a task for them', () => {
  it('about one who opted out rings the bell instead, says so, and the run goes on; an agent is told why there is none', async () => {
    for (const error of ['opted_out', 'suppressed']) {
      h.callTool.mockResolvedValue({ status: 200, ok: false, error })
      expect(await team.execute(ctx()), error).toEqual({ kind: 'next', port: 'out', output: { ok: true, created: false } })
      expect(h.bell, error).toHaveBeenLastCalledWith({ title: 'Call the shopper', message: 'They asked not to be contacted again. Arrived broken', severity: 'warning' })
      h.bell.mockClear()
      expect(await team.execute(ctx({ [TOOL_ARGS_KEY]: {} })), error).toEqual({ kind: 'fail', error })
      expect(h.bell, error).not.toHaveBeenCalled()
    }
    // Asked during this run: the bell says it by itself.
    await team.execute({ ...ctx(), contact: { id: 'c1', opted_out_at: '2026-12-02T06:00:00.000Z' } })
    expect(h.bell).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'Arrived broken' }))
  })

  it('any other refusal fails the step, and a task that was made goes on', async () => {
    h.callTool.mockResolvedValueOnce({ status: 200, ok: false, error: 'task_limit' })
    expect(await team.execute(ctx())).toEqual({ kind: 'fail', error: 'task_limit' })
    h.callTool.mockResolvedValueOnce({ status: 200, ok: true, data: { taskId: 't1' } })
    expect(await team.execute(ctx())).toEqual({ kind: 'next', port: 'out', output: { ok: true, taskId: 't1' } })
  })
})
