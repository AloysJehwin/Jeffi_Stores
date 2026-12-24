import { describe, it, expect, vi, beforeEach } from 'vitest'

// The Team step's task for somebody who opted out on the way there.
const h = vi.hoisted(() => ({ callTool: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ callTool: (...a: unknown[]) => h.callTool(...a), errText: (e: any) => String(e?.message || 'error') }))
vi.mock('@controller/lib/outreach/workflows/nodes/channels', () => ({ notifyStaff: { execute: vi.fn() } }))
vi.mock('@controller/lib/outreach/workflows/nodes/human-task', () => ({ humanTask: { execute: vi.fn() } }))
vi.mock('@controller/lib/outreach/workflows/nodes/people', () => ({ humanApproval: { execute: vi.fn() } }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase' }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: async () => ({ enabled: true, test_numbers: [] }) }))
vi.mock('@controller/lib/outreach/workflows/recipient', () => ({ recipientRefusal: async () => null }))

import { TOOL_ARGS_KEY } from '@controller/lib/outreach/workflows/expr'
import { team } from '@controller/lib/outreach/workflows/nodes/team-app'

const ctx = (scope: Record<string, unknown> = {}) =>
  ({ config: { operation: 'create_task', title: 'Call the shopper' }, contact: { id: 'c1' }, run: { id: 'r1' }, node: { id: 'n' }, scope, allowedTools: [] }) as any

beforeEach(() => vi.clearAllMocks())

describe('team: a task for them', () => {
  it('ends the run for one who opted out: nobody rings them by hand either; an agent is told why', async () => {
    for (const error of ['opted_out', 'suppressed']) {
      h.callTool.mockResolvedValue({ status: 200, ok: false, error })
      expect(await team.execute(ctx()), error).toEqual({ kind: 'end', outcome: 'opted_out' })
      expect(await team.execute(ctx({ [TOOL_ARGS_KEY]: {} })), error).toEqual({ kind: 'fail', error })
    }
  })

  it('any other refusal fails the step, and a task that was made goes on', async () => {
    h.callTool.mockResolvedValueOnce({ status: 200, ok: false, error: 'task_limit' })
    expect(await team.execute(ctx())).toEqual({ kind: 'fail', error: 'task_limit' })
    h.callTool.mockResolvedValueOnce({ status: 200, ok: true, data: { taskId: 't1' } })
    expect(await team.execute(ctx())).toEqual({ kind: 'next', port: 'out', output: { ok: true, taskId: 't1' } })
  })
})
