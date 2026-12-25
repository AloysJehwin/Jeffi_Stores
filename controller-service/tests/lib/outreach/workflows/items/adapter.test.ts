// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ executors: {} as Record<string, any> }))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn(async () => ({ rows: [] })) }) }))
vi.mock('@controller/lib/outreach/workflows/recipient', () => ({ NO_CONTACT: { id: '', phone: '' }, recipientScope: () => null }))
vi.mock('@controller/lib/outreach/workflows/test-numbers', () => ({ isTestRecipient: async () => false }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ at: (now: Date, m: number) => new Date(now.getTime() + m * 60_000), minutesOf: (v: unknown, f: number) => Number(v) || f, stopNote: () => '' }))
vi.mock('@controller/lib/outreach/workflows/library/registry', () => ({ executorOf: (t: string) => h.executors[t] ?? null }))
vi.mock('@controller/lib/outreach/workflows/engine/execute', () => ({ execute: (ctx: any) => h.executors[ctx.node.type].execute(ctx) }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: vi.fn(async () => ({})) }))

import { runLegacyNode } from '@controller/lib/outreach/workflows/items/adapter'
import type { RunEnv } from '@controller/lib/outreach/workflows/items/runtime'
import type { ItemsResult } from '@controller/lib/outreach/workflows/items/types'
import { humanApproval } from '@controller/lib/outreach/workflows/nodes/people'
import { stepKey, type NodeExecutor } from '@controller/lib/outreach/workflows/nodes/types'
import type { WaitSpec, WorkflowEvent, WorkflowEventKind, WorkflowRunRow } from '@controller/lib/outreach/workflows/types'
import { fakeCtx, items } from './fake-ctx'

const SINCE = '2026-12-25T10:00:00.000Z'
const LATER = '2026-12-25T12:00:00.000Z'
const NEXT_DAY = '2026-12-26T12:00:00.000Z'
const CALL = { event: 'call.ended' as const, match: { callId: 'c1' }, timeoutAt: LATER }
const ev = (kind: WorkflowEventKind, data: Record<string, unknown> = {}): WorkflowEvent => ({ kind, subjectType: 'none', subjectId: null, data })
/** The step the adapter runs for a type. */
const behind = (type: string, executor: NodeExecutor) => void (h.executors[type] = executor)

/** One step of a run, with what the engine around it keeps (items/drive.ts): the step count, the wait and the node's state. */
function step(type: string, config: Record<string, unknown>, ...list: Record<string, unknown>[]) {
  const run = { id: 'r1', workflow_id: 'w1', subject_type: 'none', subject_id: null, steps: 3, wait: null, source: 'test', is_test: true, is_dry: false, started_at: SINCE, context: { trigger: { kind: 'trigger.manual', data: {} }, vars: {}, nodes: {} } } as unknown as WorkflowRunRow
  const ctx = fakeCtx(type, config, items(...list), { run })
  const env: RunEnv = { run, graph: ctx.graph, workflow: { id: 'w1', name: 'W', slug: 'w', active: true, timezone: 'Asia/Kolkata' }, test: true, dry: false, vars: {}, usePins: false }
  let wait: WaitSpec | null = null
  let state: unknown
  const take = (r: ItemsResult) => {
    run.steps++
    wait = r.kind === 'wait' ? { since: SINCE, ...r.wait, nodeId: 'n1' } : null
    state = r.kind === 'wait' ? r.state : undefined
    return r
  }
  return {
    nodes: () => run.context.nodes as Record<string, any>,
    start: async () => take(await runLegacyNode(env, ctx)),
    hear: async (event: WorkflowEvent | 'timeout') => take(await runLegacyNode({ ...env, waited: wait }, ctx, { event, state })),
  }
}

const parked = (r: ItemsResult) => {
  if (r.kind !== 'wait') throw new Error(`expected a wait, got ${r.kind}`)
  return r.wait
}
const outputs = (r: ItemsResult) => {
  if (r.kind !== 'output') throw new Error(`expected an output, got ${r.kind}`)
  return r.outputs.map(slot => slot.map(x => x.json))
}

describe('a step that waits, in a workflow built from blank', () => {
  it('leaves on the run what it has started, and reads it there when it goes on', async () => {
    behind('phone_call', {
      execute: async () => ({ kind: 'wait', wait: CALL, output: { callId: 'c1', jobId: 'j1' } }),
      resume: ctx => ({ port: 'out', output: { ...(ctx.run.context.nodes.n1 as object), answered: true } }),
    })
    const s = step('phone_call', { operation: 'place' }, { phone: '9876543210' })
    expect(parked(await s.start())).toEqual(CALL)
    expect(s.nodes().n1).toEqual({ callId: 'c1', jobId: 'j1' })
    expect(outputs(await s.hear(ev('call.ended')))).toEqual([[{ callId: 'c1', jobId: 'j1', answered: true }]])
  })

  it('an approval by two needs both', async () => {
    behind('human.approval', humanApproval)
    const s = step('human.approval', { title: 'Refund', approvals: 2 }, { order: 'A1' })
    await s.start()
    const first = await s.hear(ev('approval.decided', { decision: 'approve', by: 'admin:a' }))
    expect(first.kind).toBe('wait')
    expect(s.nodes().n1).toMatchObject({ status: 'pending', approvalsNeeded: 2, approvals: [{ by: 'admin:a' }] })
    const [approved, rejected, timeout] = outputs(await s.hear(ev('approval.decided', { decision: 'approve', by: 'admin:b' })))
    expect(approved).toMatchObject([{ status: 'approved', approvals: [{ by: 'admin:a' }, { by: 'admin:b' }] }])
    expect([rejected, timeout]).toEqual([[], []])
  })

  it('one that keeps waiting keeps when it began and its time limit, with its progress and the new match', async () => {
    let seen: WaitSpec | null = null
    behind('agent_handover', {
      execute: async () => ({ kind: 'wait', wait: { event: 'agent.finished', match: { jobId: ['j1', 'j2'] }, timeoutAt: LATER }, output: { started: 2 } }),
      resume: ctx => {
        seen = ctx.run.wait
        return { keepWaiting: true, progress: { done: 1 }, match: { jobId: ['j2'] } }
      },
    })
    const s = step('agent_handover', { operation: 'team' }, { phone: '9876543210' })
    await s.start()
    const still = await s.hear(ev('agent.finished', { jobId: 'j1' }))
    expect(seen).toMatchObject({ since: SINCE, timeoutAt: LATER, match: { jobId: ['j1', 'j2'] } })
    expect(parked(still)).toMatchObject({ event: 'agent.finished', match: { jobId: ['j2'] }, timeoutAt: LATER, since: SINCE })
    expect(s.nodes().n1).toEqual({ started: 2, done: 1 })
  })

  it('one that starts a new wait begins anew', async () => {
    behind('agent_handover', {
      execute: async () => ({ kind: 'wait', wait: { event: 'agent.finished', match: { jobId: ['j1'] }, timeoutAt: LATER }, output: { jobId: 'j1' } }),
      resume: () => ({ kind: 'wait', wait: { event: 'agent.finished', match: { jobId: ['j1'] }, timeoutAt: NEXT_DAY }, output: { jobId: 'j1', bookedFor: LATER } }),
    })
    const s = step('agent_handover', { operation: 'agent' }, { phone: '9876543210' })
    await s.start()
    const wait = parked(await s.hear('timeout'))
    expect(wait.timeoutAt).toBe(NEXT_DAY)
    expect(wait.since).toBeUndefined()
    expect(s.nodes().n1).toEqual({ jobId: 'j1', bookedFor: LATER })
  })

  it('each item of a list has a key of its own, also after a wait', async () => {
    const keys: string[] = []
    behind('phone_call', {
      execute: async ctx => {
        keys.push(stepKey(ctx))
        return ctx.item === 1 ? { kind: 'wait', wait: CALL } : { kind: 'next', port: 'out', output: {} }
      },
      resume: () => ({ port: 'out' }),
    })
    const s = step('phone_call', { operation: 'place' }, { n: 1 }, { n: 2 }, { n: 3 })
    await s.start()
    await s.hear(ev('call.ended'))
    expect(keys).toEqual(['3', '3.1', '4.2'])
  })

  it('a step without an output of its own does not find the last item’s', async () => {
    let read: unknown
    behind('phone_call', {
      execute: async ctx => (ctx.item ? { kind: 'wait', wait: CALL } : { kind: 'next', port: 'out', output: { jobId: 'first' } }),
      resume: ctx => {
        read = ctx.run.context.nodes.n1
        return { port: 'out' }
      },
    })
    const s = step('phone_call', { operation: 'place' }, { n: 1 }, { n: 2 })
    await s.start()
    await s.hear(ev('call.ended'))
    expect(read).toEqual({})
  })

  it('a retry after the next item failed still has what this one had started', async () => {
    let down = true
    behind('phone_call', {
      execute: async ctx => {
        if (!ctx.item) return { kind: 'wait', wait: CALL, output: { jobId: 'j1' } }
        if (down) throw new Error('provider down')
        return { kind: 'next', port: 'out', output: { n: 2 } }
      },
      resume: ctx => ({ port: 'out', output: { ended: (ctx.run.context.nodes.n1 as { jobId?: string }).jobId } }),
    })
    const s = step('phone_call', { operation: 'place' }, { n: 1 }, { n: 2 })
    await s.start()
    await expect(s.hear(ev('call.ended'))).rejects.toThrow('provider down')
    expect(s.nodes().n1).toEqual({ jobId: 'j1' })
    down = false
    expect(outputs(await s.hear(ev('call.ended')))).toEqual([[{ ended: 'j1' }, { n: 2 }]])
  })

  it('a WhatsApp reply is the last reply an AI step reads', async () => {
    behind('whatsapp', {
      execute: async () => ({ kind: 'wait', wait: { event: 'whatsapp.reply', match: {}, timeoutAt: LATER } }),
      resume: (_ctx, event) => ({ port: 'out', output: event === 'timeout' ? { timedOut: true } : { text: event.data.text } }),
    })
    const replied = step('whatsapp', { operation: 'wait_reply' }, { phone: '9876543210' })
    await replied.start()
    await replied.hear(ev('whatsapp.reply', { text: 'Yes please' }))
    expect(replied.nodes().last_reply).toEqual({ text: 'Yes please' })

    const silent = step('whatsapp', { operation: 'wait_reply' }, { phone: '9876543210' })
    await silent.start()
    await silent.hear('timeout')
    expect(silent.nodes().last_reply).toBeUndefined()
  })
})
