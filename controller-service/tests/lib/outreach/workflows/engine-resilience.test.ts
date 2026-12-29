// @vitest-environment node
//
// How the engine behaves when things go wrong around a node: loops, graphs that no longer match the manifest, contacts
// that change mid-run, a worker that dies, two events for one run. The tests marked `it.fails` describe a gap in engine.ts
// that is written up in infra/docs/plans/WORKFLOW_NODES_AUDIT.md; once the fix there is applied, delete the `.fails`.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { addRunTo, edge, line, makePool, newDb, node, stepLog, type FakeDb } from './engine-harness'

const h = vi.hoisted(() => ({
  pool: null as any,
  executors: {} as Record<string, any>,
  workflows: new Map<string, any>(),
  versions: new Map<string, any>(),
  state: vi.fn(),
  suppressed: vi.fn(),
  phoneBusy: vi.fn(),
  bell: vi.fn(async () => {}),
}))

vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: (...a: unknown[]) => (h.bell as (...x: unknown[]) => unknown)(...a) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => h.pool }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: (...a: unknown[]) => h.suppressed(...a) }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: (...a: unknown[]) => h.state(...a) }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ phoneHolder: async (...a: unknown[]) => ((await h.phoneBusy(...a)) ? { kind: 'agent_run', id: 'run0', status: 'active', what: null, since: '2026-01-01T00:00:00.000Z' } : null), SHOWCASE_PROGRAM: 'showcase-offer', contactProgram: () => 'store' }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/store/triggers', () => ({ findTriggerCandidates: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes', () => ({ NODE_EXECUTORS: h.executors }))
vi.mock('@controller/lib/outreach/workflows/library/registry', () => ({ executorOf: (t: string) => h.executors[t] ?? null }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ NIL_UUID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({
  getWorkflowRow: async (id: string) => h.workflows.get(id) ?? null,
  getVersion: async (id: string) => h.versions.get(id) ?? null,
  toWorkflow: (r: unknown) => r,
}))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ toRun: (r: unknown) => ({ ...(r as object) }), startRun: vi.fn() }))

import { advanceRun, emitWorkflowEvent, runDueWorkflows } from '@controller/lib/outreach/workflows/engine'
import { NODE_MANIFEST } from '@controller/lib/outreach/workflows/node-manifest'
import { startRun } from '@controller/lib/outreach/workflows/runs'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import { MAX_STEPS_PER_ADVANCE, MAX_STEPS_PER_RUN, type WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const NOW = new Date('2026-12-02T06:00:00.000Z')
const min = (n: number) => new Date(NOW.getTime() + n * 60_000)
const CONTACT = { id: 'c1', phone: '+919876543210', status: 'interested', kind: 'lead', opted_out_at: null, handoff_at: null, owner_name: 'Ravi', business_name: 'Sharma Sweets', extra: {} }

let db: FakeDb
const TEST_SPECS = {
  ask: { label: 'Ask', category: 'flow', description: 'Test node: its resume parks it again (C10).', ports: ['out'], waits: true, fields: [] },
  answer: { label: 'Answer', category: 'flow', description: 'Test node: ends with a result (C9).', ports: [], fields: [] },
}
const reply = (data: Record<string, unknown> = {}) => ({ kind: 'whatsapp.reply' as const, subjectType: 'contact' as const, subjectId: 'c1', data })

function publish(graph: WorkflowGraph, wfId = 'w1', versionId = 'v1') {
  h.workflows.set(wfId, { id: wfId, slug: wfId, scope: 'outreach', status: 'active', current_version_id: versionId, draft_graph: graph })
  h.versions.set(versionId, { id: versionId, workflow_id: wfId, version: 1, graph })
}
const start = (graph: WorkflowGraph, over: Record<string, unknown> = {}) => {
  publish(graph)
  return addRunTo(db, graph, 'r1', 'w1', 'v1', over, NOW)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  db = newDb({ c1: { ...CONTACT } })
  h.pool = makePool(db)
  h.workflows.clear()
  h.versions.clear()
  h.state.mockResolvedValue({ enabled: true })
  h.suppressed.mockResolvedValue(false)
  h.phoneBusy.mockResolvedValue(false)
  for (const k of Object.keys(h.executors)) delete h.executors[k]
  Object.assign(h.executors, {
    'trigger.manual': { execute: async () => ({ kind: 'next', port: 'out', output: {} }) },
    set: { execute: vi.fn(async (ctx: any) => ({ kind: 'next', port: 'out', vars: ctx.config.values, output: ctx.config.values })) },
    end: { execute: vi.fn(async (ctx: any) => ({ kind: 'end', outcome: String(ctx.config.outcome) })) },
    delay: { execute: vi.fn(async (ctx: any) => ({ kind: 'delay', until: new Date(ctx.now.getTime() + 60 * 60_000).toISOString() })) },
    'wait.reply': {
      execute: async () => ({ kind: 'wait', wait: { event: 'whatsapp.reply', match: {}, timeoutAt: '2026-12-02T08:00:00.000Z' } }),
      resume: (_c: unknown, ev: any) => (ev === 'timeout' ? { port: 'timeout', output: { timedOut: true } } : { port: 'reply', output: { text: ev.data.text } }),
    },
    'wait.event': {
      execute: async () => ({ kind: 'wait', wait: { event: 'call.ended', match: {}, timeoutAt: null } }),
      resume: (_c: unknown, ev: any) => (ev === 'timeout' ? { port: 'timeout' } : { port: 'event', output: ev.data }),
    },
    'whatsapp.template': { execute: vi.fn(async () => ({ kind: 'next', port: 'ok', output: { sent: true } })) },
    // The engine forks and joins itself (WP2.1); these are never called but must exist.
    'flow.parallel': { execute: async () => ({ kind: 'next', port: 'a' }) },
    'flow.merge': { execute: async () => ({ kind: 'next', port: 'out' }) },
    'flow.stop': { execute: async () => ({ kind: 'fail', error: 'boom' }) },
    // A node whose resume parks it again twice, then lets it go (C10).
    ask: {
      execute: async () => ({ kind: 'wait', wait: { event: 'call.ended', match: {}, timeoutAt: '2026-12-02T08:00:00.000Z' } }),
      resume: vi.fn((ctx: any) => {
        const n = Number((ctx.run.context.nodes.ask as any)?.asked ?? 0)
        return n < 2 ? { kind: 'wait', wait: { event: 'call.ended', match: {}, timeoutAt: '2026-12-02T09:00:00.000Z' }, output: { asked: n + 1 } } : { port: 'out', output: { asked: n } }
      }),
    },
    answer: { execute: vi.fn(async () => ({ kind: 'end', outcome: 'ok', result: { x: 1 } })) },
  })
  // The engine fails a node type the manifest does not know (unknown_node), so the two test-only nodes get entries.
  Object.assign(NODE_MANIFEST as Record<string, unknown>, TEST_SPECS)
})
afterEach(() => {
  vi.useRealTimers()
  for (const k of Object.keys(TEST_SPECS)) delete (NODE_MANIFEST as Record<string, unknown>)[k]
})

describe('loops', () => {
  it('a loop that passes a wait keeps living: it parks on every lap and never trips a limit', async () => {
    start(line([node('t', 'trigger.manual'), node('d', 'delay', { minutes: 60 }), node('s', 'set', { values: { lap: 'x' } })], [edge('t', 'out', 'd'), edge('d', 'out', 's'), edge('s', 'out', 'd')]))
    expect(await advanceRun('r1')).toEqual({ status: 'waiting' })
    for (let lap = 1; lap <= 4; lap++) {
      await runDueWorkflows(min(61 * lap))
      expect(db.runs.r1.status).toBe('waiting')
    }
    expect(db.runs.r1.steps).toBe(10)
    expect(Object.keys(db.runs.r1.context.nodes).sort()).toEqual(['d', 's', 't'])
  })

  it('a loop that never waits is cut at the per-advance budget, then failed at the per-run cap, with one step row per step', async () => {
    start(line([node('t', 'trigger.manual'), node('a', 'set', { values: { x: '1' } }), node('b', 'set', { values: { y: '2' } })], [edge('t', 'out', 'a'), edge('a', 'out', 'b'), edge('b', 'out', 'a')]))
    expect(await advanceRun('r1')).toEqual({ status: 'running' })
    expect(db.runs.r1.steps).toBe(MAX_STEPS_PER_ADVANCE)
    for (let i = 0; i < 30 && db.runs.r1.status === 'running'; i++) await runDueWorkflows(min(i))
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'step_limit', steps: MAX_STEPS_PER_RUN })
    expect(db.steps).toHaveLength(MAX_STEPS_PER_RUN)
    await runDueWorkflows(min(500))
    expect(db.steps).toHaveLength(MAX_STEPS_PER_RUN)
  })
})

describe('a graph that no longer fits', () => {
  it('an edge to a node that is not there fails the run after the step that took it, without throwing', async () => {
    start(line([node('t', 'trigger.manual')], [edge('t', 'out', 'ghost')]))
    expect(await advanceRun('r1')).toEqual({ status: 'failed' })
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'node_missing', lease_until: null })
    expect(stepLog(db)).toEqual(['t:ok:out'])
  })

  it('a node type removed from the manifest after publishing fails the run there, keeping the steps before it', async () => {
    start(line([node('t', 'trigger.manual'), node('s', 'set', { values: { a: '1' } }), node('x', 'legacy.node', {}), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 's'), edge('s', 'out', 'x'), edge('x', 'out', 'e')]))
    expect(await advanceRun('r1')).toEqual({ status: 'failed' })
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'unknown_node:legacy.node' })
    expect(stepLog(db)).toEqual(['t:ok:out', 's:ok:out'])
    expect(h.executors.end.execute).not.toHaveBeenCalled()
  })

  it('a run already parked on a node whose type was removed still moves on through "out" when its event comes', async () => {
    start(line([node('t', 'trigger.manual'), node('w', 'legacy.wait', {}), node('e', 'end', { outcome: 'resumed' })], [edge('t', 'out', 'w'), edge('w', 'out', 'e')]), {
      status: 'waiting',
      current_node_id: 'w',
      wait: { event: 'whatsapp.reply', match: {}, timeoutAt: null, nodeId: 'w' },
      wake_at: iso(min(60)),
    })
    expect(await emitWorkflowEvent(reply({ text: 'hi' }))).toEqual({ resumed: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'resumed' })
  })

  it('and through the cron when it only times out', async () => {
    start(line([node('t', 'trigger.manual'), node('w', 'legacy.wait', {}), node('e', 'end', { outcome: 'timed-out' })], [edge('t', 'out', 'w'), edge('w', 'out', 'e')]), {
      status: 'waiting',
      current_node_id: 'w',
      wait: { event: 'whatsapp.reply', match: {}, timeoutAt: iso(min(60)), nodeId: 'w' },
      wake_at: iso(min(60)),
    })
    await runDueWorkflows(min(61))
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'timed-out' })
  })
})

const iso = (d: Date) => d.toISOString()

describe('the contact changes while the run waits', () => {
  const graph = () =>
    line([node('t', 'trigger.manual'), node('w', 'wait.reply', {}), node('m', 'whatsapp.template', { template: 'x' }), node('e', 'end', { outcome: 'sent' })], [edge('t', 'out', 'w'), edge('w', 'reply', 'm'), edge('w', 'timeout', 'e'), edge('m', 'ok', 'e')])

  it('opted out while waiting: the reply moves the run to the message node, the gate ends it, nothing is sent', async () => {
    start(graph())
    await advanceRun('r1')
    db.contacts.c1.opted_out_at = iso(min(5))
    expect(await emitWorkflowEvent(reply({ text: 'hello' }))).toEqual({ resumed: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'opted_out' })
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })

  it('suppressed while waiting: same', async () => {
    start(graph())
    await advanceRun('r1')
    h.suppressed.mockResolvedValue(true)
    await emitWorkflowEvent(reply())
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'opted_out' })
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })

  it('handed to a person while waiting: the run ends handed_off and sends nothing', async () => {
    start(graph())
    await advanceRun('r1')
    db.contacts.c1.handoff_at = iso(min(5))
    await emitWorkflowEvent(reply())
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'handed_off' })
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })

  it('erased while waiting: the run fails with no_contact and no node runs for them', async () => {
    start(graph())
    await advanceRun('r1')
    delete db.contacts.c1
    await emitWorkflowEvent(reply())
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'no_contact' })
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })

  it('erased while waiting and the wait times out instead: the same', async () => {
    start(graph())
    await advanceRun('r1')
    delete db.contacts.c1
    await runDueWorkflows(min(200))
    expect(db.runs.r1).toMatchObject({ status: 'failed' })
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })
})

describe('a worker that dies, and a node that throws, in a channel node', () => {
  const graph = () => line([node('t', 'trigger.manual'), node('m', 'whatsapp.template', { template: 'x' }), node('e', 'end', { outcome: 'done' })], [edge('t', 'out', 'm'), edge('m', 'ok', 'e'), edge('m', 'error', 'e')])

  it('a run whose lease lapsed while its message node was in flight is taken over by the next tick, which runs that node again exactly once', async () => {
    start(graph(), { current_node_id: 'm', steps: 1, lease_until: iso(min(-5)) })
    expect(await runDueWorkflows(NOW)).toMatchObject({ resumed: 1 })
    expect(h.executors['whatsapp.template'].execute).toHaveBeenCalledTimes(1)
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'done', lease_until: null })
  })

  it('does not take a run whose worker is still alive (lease not yet lapsed)', async () => {
    start(graph(), { current_node_id: 'm', steps: 1, lease_until: iso(min(1)) })
    await runDueWorkflows(NOW)
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
    expect(db.runs.r1.status).toBe('running')
  })

  it('a throw rolls the phone lock back, frees the connection and takes the error exit', async () => {
    h.executors['whatsapp.template'].execute.mockRejectedValue(new Error('provider down'))
    start(graph())
    await advanceRun('r1')
    expect(db.statements).toContain('ROLLBACK')
    expect(db.statements).not.toContain('COMMIT')
    expect(stepLog(db)).toEqual(['t:ok:out', 'm:error:error', 'e:ok'])
    expect(db.steps[1].error).toBe('provider down')
    expect(db.runs.r1.status).toBe('completed')
  })
})

describe('two events for one run', () => {
  const twoWaits = () =>
    line([node('t', 'trigger.manual'), node('w1', 'wait.reply', {}), node('w2', 'wait.event', {}), node('e', 'end', { outcome: 'done' })], [edge('t', 'out', 'w1'), edge('w1', 'reply', 'w2'), edge('w2', 'event', 'e')])

  it('delivered at the same moment, only one moves the run', async () => {
    start(
      line([node('t', 'trigger.manual'), node('w', 'wait.reply', {}), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'w'), edge('w', 'reply', 'e')])
    )
    await advanceRun('r1')
    const [a, b] = await Promise.all([emitWorkflowEvent(reply({ text: 'one' })), emitWorkflowEvent(reply({ text: 'one' }))])
    expect(a.resumed + b.resumed).toBe(1)
    expect(stepLog(db).filter(s => s.startsWith('w:ok'))).toEqual(['w:ok:reply'])
    expect(db.runs.r1.status).toBe('completed')
  })

  it('the same event twice, one after the other, moves it once', async () => {
    start(twoWaits())
    await advanceRun('r1')
    expect(await emitWorkflowEvent(reply({ text: 'one' }))).toEqual({ resumed: 1 })
    expect(await emitWorkflowEvent(reply({ text: 'one' }))).toEqual({ resumed: 0 })
    expect(db.runs.r1).toMatchObject({ status: 'waiting', current_node_id: 'w2' })
  })

  // B read the run while it waited at w1, and claims it only after A moved it on to w2: B's answer belongs to w1.
  it('an event that read the run at one wait does not answer the next wait', async () => {
    start(twoWaits())
    await advanceRun('r1')
    let release!: () => void
    const gate = new Promise<void>(r => (release = r))
    let claims = 0
    const inner = h.pool.query
    h.pool.query = vi.fn(async (sql: string, p?: unknown[]) => {
      if (sql.replace(/\s+/g, ' ').startsWith('UPDATE workflow_runs SET lease_until = $2, lease_token = $5::uuid, updated_at = now() WHERE id = $1') && ++claims === 2) await gate
      return inner(sql, p)
    })
    h.pool.connect = async () => ({ query: h.pool.query, release: vi.fn() })
    const a = emitWorkflowEvent(reply({ text: 'one' }))
    const b = emitWorkflowEvent(reply({ text: 'one' }))
    await a
    release()
    await b
    expect(db.runs.r1).toMatchObject({ status: 'waiting', current_node_id: 'w2' })
    expect(stepLog(db).filter(s => s.startsWith('w2:ok'))).toEqual([])
  })
})

describe('cancelling', () => {
  // runs.cancelRun marks the row cancelled while a worker may be mid-node; the worker's save then wrote its own status over it.
  it('a run cancelled while a node is executing stays cancelled', async () => {
    start(line([node('t', 'trigger.manual'), node('s', 'set', { values: { a: '1' } }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 's'), edge('s', 'out', 'e')]))
    h.executors.set.execute = async () => {
      db.runs.r1.status = 'cancelled'
      db.runs.r1.lease_until = null
      return { kind: 'next', port: 'out', output: {} }
    }
    await advanceRun('r1')
    expect(db.runs.r1.status).toBe('cancelled')
  })

  it('a cancelled run is not claimed, resumed or ticked again', async () => {
    start(line([node('t', 'trigger.manual'), node('w', 'wait.reply', {}), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'w'), edge('w', 'reply', 'e')]))
    await advanceRun('r1')
    Object.assign(db.runs.r1, { status: 'cancelled', wait: null, wake_at: null, lease_until: null })
    expect(await advanceRun('r1')).toBeNull()
    expect(await emitWorkflowEvent(reply())).toEqual({ resumed: 0 })
    await runDueWorkflows(min(10_000))
    expect(db.runs.r1.status).toBe('cancelled')
    expect(stepLog(db)).toEqual(['t:ok:out', 'w:waiting'])
  })
})

describe('an executor that breaks its contract', () => {
  it('returning nothing fails the run with a reason instead of retrying for ever', async () => {
    h.executors.set.execute = async () => undefined
    start(line([node('t', 'trigger.manual'), node('s', 'set', { values: { a: '1' } })], [edge('t', 'out', 's')]))
    expect(await advanceRun('r1')).toEqual({ status: 'failed' })
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'invalid_result' })
    expect(stepLog(db)).toEqual(['t:ok:out', 's:error'])
  })

  it('an unknown result kind fails the same way', async () => {
    h.executors.set.execute = async () => ({ kind: 'explode' })
    start(line([node('t', 'trigger.manual'), node('s', 'set', { values: { a: '1' } })], [edge('t', 'out', 's')]))
    await advanceRun('r1')
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'invalid_result' })
  })
})

// ---- runtime core: fencing, heartbeat, abort, poison runs, context caps, subjects, onError (infra/docs/plans/WORKFLOWS_N8N_PARITY.md WP1.1) ----

describe('fencing: one advancer per run', () => {
  it('an advancer that lost its lease writes nothing; the one that holds it finishes the run', async () => {
    let release!: () => void
    const gate = new Promise<void>(r => (release = r))
    let calls = 0
    h.executors.set.execute = vi.fn(async () => {
      if (++calls === 1) await gate
      return { kind: 'next', port: 'out', output: { calls } }
    })
    start(line([node('t', 'trigger.manual'), node('s', 'set', { values: { a: '1' } }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 's'), edge('s', 'out', 'e')]))
    const first = advanceRun('r1')
    await vi.waitFor(() => expect(calls).toBe(1))
    db.runs.r1.lease_until = iso(min(-1)) // its lease lapsed while the node was in flight
    expect(await advanceRun('r1')).toEqual({ status: 'completed' })
    const steps = db.steps.length
    const token = db.runs.r1.lease_token
    release()
    expect(await first).toEqual({ status: 'cancelled' })
    expect(db.steps).toHaveLength(steps)
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'x', lease_token: token })
    expect(h.executors.end.execute).toHaveBeenCalledTimes(1)
  })

  it('every claim hands out a new token', async () => {
    start(line([node('t', 'trigger.manual'), node('w', 'wait.reply', {})], [edge('t', 'out', 'w')]))
    await advanceRun('r1')
    const a = db.runs.r1.lease_token
    expect(a).toBeTruthy()
    await emitWorkflowEvent(reply())
    expect(db.runs.r1.lease_token).not.toBe(a)
  })
})

describe('heartbeat and abort', () => {
  const slow = (extra: Record<string, unknown> = {}) => ({ ...node('s', 'set', { values: { a: '1' } }), ...extra })
  const graph = (n = slow()) => line([node('t', 'trigger.manual'), n, node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 's'), edge('s', 'out', 'e')])
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })

  it('renews the lease every 30 s while a node runs past the 90 s lease, so nobody else claims the run', async () => {
    let release!: () => void
    const gate = new Promise<void>(r => (release = r))
    let started = false
    h.executors.set.execute = async () => {
      started = true
      await gate
      return { kind: 'next', port: 'out', output: {} }
    }
    start(graph())
    const p = advanceRun('r1')
    await vi.advanceTimersByTimeAsync(0)
    expect(started).toBe(true)
    await vi.advanceTimersByTimeAsync(100_000)
    expect(new Date(db.runs.r1.lease_until).getTime()).toBeGreaterThan(Date.now())
    expect(await advanceRun('r1')).toBeNull()
    release()
    expect(await p).toEqual({ status: 'completed' })
  })

  it('fires the signal on the node time limit and fails the run with node_timeout', async () => {
    let signal!: AbortSignal
    h.executors.set.execute = (ctx: any) => {
      signal = ctx.signal
      return new Promise(() => {})
    }
    start(graph(slow({ settings: { timeoutSeconds: 5 } })))
    const p = advanceRun('r1')
    await vi.advanceTimersByTimeAsync(5_001)
    expect(signal.aborted).toBe(true)
    expect(await p).toEqual({ status: 'failed' })
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'node_timeout' })
  })

  it('fires the signal when the run is cancelled, and the cancel stays', async () => {
    let signal!: AbortSignal
    h.executors.set.execute = (ctx: any) => {
      signal = ctx.signal
      return new Promise(resolve => ctx.signal.addEventListener('abort', () => resolve({ kind: 'next', port: 'out', output: {} })))
    }
    start(graph())
    const p = advanceRun('r1')
    await vi.advanceTimersByTimeAsync(0)
    Object.assign(db.runs.r1, { status: 'cancelled', lease_until: null })
    await vi.advanceTimersByTimeAsync(31_000)
    expect(signal.aborted).toBe(true)
    expect(await p).toEqual({ status: 'cancelled' })
    expect(db.runs.r1.status).toBe('cancelled')
    expect(h.executors.end.execute).not.toHaveBeenCalled()
  })

  it('fires the signal when another advancer holds the lease', async () => {
    let signal!: AbortSignal
    h.executors.set.execute = (ctx: any) => {
      signal = ctx.signal
      return new Promise(resolve => ctx.signal.addEventListener('abort', () => resolve({ kind: 'next', port: 'out', output: {} })))
    }
    start(graph())
    const p = advanceRun('r1')
    await vi.advanceTimersByTimeAsync(0)
    db.runs.r1.lease_token = 'someone-else'
    await vi.advanceTimersByTimeAsync(31_000)
    expect(signal.aborted).toBe(true)
    expect(await p).toEqual({ status: 'cancelled' })
    expect(db.runs.r1).toMatchObject({ status: 'running', lease_token: 'someone-else' })
    expect(h.executors.end.execute).not.toHaveBeenCalled()
  })
})

describe('poison runs', () => {
  it('backs off 2, 4, 8, 16 minutes and fails with engine_error on the fifth advance that throws, raising the alert', async () => {
    const real = h.pool.query
    h.pool.query = vi.fn(async (sql: string, p?: any[]) => {
      if (String(sql).startsWith('INSERT INTO workflow_steps')) throw new Error('disk full')
      return real(sql, p)
    })
    start(line([node('t', 'trigger.manual'), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'e')]))
    for (const [n, mins] of [[1, 2], [2, 4], [3, 8], [4, 16]]) {
      expect(await advanceRun('r1')).toBeNull()
      expect(db.runs.r1).toMatchObject({ status: 'running', advance_errors: n, last_advance_error: 'disk full' })
      expect(new Date(db.runs.r1.lease_until).getTime() - NOW.getTime()).toBe(mins * 60_000)
      db.runs.r1.lease_until = null
    }
    expect(await advanceRun('r1')).toBeNull()
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'engine_error: disk full', lease_until: null })
    expect(h.bell).toHaveBeenCalledWith(expect.objectContaining({ type: 'workflow_run_failed', entityId: 'w1' }))
    expect(await advanceRun('r1')).toBeNull()
  })

  it('a good save resets the count', async () => {
    start(line([node('t', 'trigger.manual'), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'e')]), { advance_errors: 3, last_advance_error: 'old' })
    expect(await advanceRun('r1')).toEqual({ status: 'completed' })
    expect(db.runs.r1).toMatchObject({ advance_errors: 0, last_advance_error: null })
  })
})

describe('the context budget', () => {
  it('a node output over 32 KB leaves a stub on the context and the whole output on the step', async () => {
    const big = 'x'.repeat(40_000)
    h.executors.set.execute = async () => ({ kind: 'next', port: 'out', output: { big } })
    start(line([node('t', 'trigger.manual'), node('s', 'set', { values: { a: '1' } }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 's'), edge('s', 'out', 'e')]))
    expect(await advanceRun('r1')).toEqual({ status: 'completed' })
    const kept = db.runs.r1.context.nodes.s
    expect(kept).toMatchObject({ truncated: true, stepSeq: 1 })
    expect(kept.preview.length).toBeLessThanOrEqual(2000)
    expect(db.steps.find(x => x.node_id === 's')!.output).toEqual({ big })
  })

  it('a run context over 512 KB fails the run with context_too_large', async () => {
    start(line([node('t', 'trigger.manual'), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'e')]), { context: { trigger: { kind: 'trigger.manual', data: {} }, vars: { big: 'x'.repeat(540_000) }, nodes: {} } })
    expect(await advanceRun('r1')).toEqual({ status: 'failed' })
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'context_too_large' })
    expect(JSON.stringify(db.runs.r1.context).length).toBeLessThan(10_000)
  })
})

describe('runs without a contact (subject none)', () => {
  const none = { subject_type: 'none', subject_id: null }
  beforeEach(() => {
    h.executors['http.request'] = { execute: vi.fn(async () => ({ kind: 'next', port: 'ok', output: { status: 200 } })) }
  })

  it('goes through logic and HTTP nodes with an empty contact and completes', async () => {
    let seen: any
    h.executors.set.execute = async (ctx: any) => {
      seen = ctx
      return { kind: 'next', port: 'out', output: {} }
    }
    start(line([node('t', 'trigger.manual'), node('s', 'set', { values: { a: '{{contact.name}}' } }), node('h', 'http.request', { url: 'https://example.com' }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 's'), edge('s', 'out', 'h'), edge('h', 'ok', 'e')]), none)
    expect(await advanceRun('r1')).toEqual({ status: 'completed' })
    expect(seen.contact.phone).toBe('')
    expect(seen.scope.contact).toEqual({})
    expect(h.executors['http.request'].execute).toHaveBeenCalledTimes(1)
  })

  it('a node that needs a contact fails the run with no_contact before it runs', async () => {
    start(line([node('t', 'trigger.manual'), node('m', 'whatsapp.template', { template: 'x' }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'm'), edge('m', 'ok', 'e')]), none)
    expect(await advanceRun('r1')).toEqual({ status: 'failed' })
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'no_contact' })
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })

  it('publishing is refused for a trigger that can start such runs when the graph has a WhatsApp node', () => {
    const trigger = NODE_MANIFEST['trigger.manual'] as { needsContact?: boolean }
    trigger.needsContact = false
    try {
      const withWa = validateGraph(line([node('t', 'trigger.manual'), node('m', 'whatsapp.template', { template: 'x' }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'm'), edge('m', 'ok', 'e')]))
      expect(withWa.errors.some(e => e.nodeId === 'm' && /set To/.test(e.message))).toBe(true)
      const without = validateGraph(line([node('t', 'trigger.manual'), node('s', 'set', { values: { a: '1' } }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 's'), edge('s', 'out', 'e')]))
      expect(without.errors.some(e => /set To/.test(e.message))).toBe(false)
    } finally {
      delete trigger.needsContact
    }
  })

  it('the error workflow starts for a failed run of any subject: none when the run has no contact', async () => {
    vi.mocked(startRun).mockResolvedValue({ skipped: 'not_found' })
    const g = line([node('t', 'trigger.manual'), node('m', 'whatsapp.template', { template: 'x' })], [edge('t', 'out', 'm')])
    h.workflows.set('w1', { id: 'w1', slug: 'w1', name: 'Main', scope: 'outreach', status: 'active', current_version_id: 'v1', draft_graph: g, settings: { errorWorkflowId: 'w2' } })
    h.versions.set('v1', { id: 'v1', workflow_id: 'w1', version: 1, graph: g })
    addRunTo(db, g, 'r1', 'w1', 'v1', none, NOW)
    await advanceRun('r1')
    expect(startRun).toHaveBeenCalledWith(expect.objectContaining({ workflowId: 'w2', subject: { type: 'none' }, sourceRef: 'error:r1', triggerData: expect.objectContaining({ failedRunId: 'r1', workflowId: 'w1', nodeId: 'm', error: 'no_contact' }) }))
    vi.mocked(startRun).mockClear()
    addRunTo(db, g, 'r2', 'w1', 'v1', {}, NOW)
    h.executors['whatsapp.template'].execute.mockRejectedValue(new Error('provider down'))
    await advanceRun('r2')
    expect(startRun).toHaveBeenCalledWith(expect.objectContaining({ subject: { type: 'contact', id: 'c1' }, sourceRef: 'error:r2' }))
  })
})

describe('wait.since', () => {
  it('every park records the start of the advance that parked', async () => {
    start(line([node('t', 'trigger.manual'), node('w', 'wait.reply', {})], [edge('t', 'out', 'w')]))
    await advanceRun('r1')
    expect(db.runs.r1.wait).toMatchObject({ nodeId: 'w', since: NOW.toISOString() })
  })
})

describe('per-node onError', () => {
  const failing = (result: unknown, onError?: string) => {
    h.executors['http.request'] = { execute: vi.fn(async () => result) }
    start(
      line(
        [node('t', 'trigger.manual'), { ...node('h', 'http.request', { url: 'https://example.com' }), ...(onError ? { settings: { onError } } : {}) }, node('ok', 'end', { outcome: 'ok-exit' }), node('bad', 'end', { outcome: 'error-exit' })],
        [edge('t', 'out', 'h'), edge('h', 'ok', 'ok'), edge('h', 'error', 'bad')]
      )
    )
  }
  const errorExit = { kind: 'next', port: 'error', output: { ok: false, error: 'boom' } }

  it('errorOutput, the default, takes the error exit', async () => {
    failing(errorExit)
    await advanceRun('r1')
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'error-exit' })
  })

  it('stop fails the run with the node error instead of taking the exit', async () => {
    failing(errorExit, 'stop')
    expect(await advanceRun('r1')).toEqual({ status: 'failed' })
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'boom' })
    expect(h.executors.end.execute).not.toHaveBeenCalled()
  })

  it('continue takes the first regular exit with the error in the output', async () => {
    failing(errorExit, 'continue')
    await advanceRun('r1')
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'ok-exit' })
    expect(db.runs.r1.context.nodes.h).toMatchObject({ ok: false, error: 'boom' })
    expect(db.steps.find(x => x.node_id === 'h')).toMatchObject({ status: 'error', error: 'boom' })
  })

  it('continue also covers a node that fails the run', async () => {
    failing({ kind: 'fail', error: 'bad_config' }, 'continue')
    await advanceRun('r1')
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'ok-exit' })
    expect(db.runs.r1.context.nodes.h).toMatchObject({ error: 'bad_config' })
  })

  it('validation rejects an unknown value', () => {
    const bad = validateGraph(line([node('t', 'trigger.manual'), ({ ...node('s', 'set', { values: { a: '1' } }), settings: { onError: 'explode' } } as ReturnType<typeof node>), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 's'), edge('s', 'out', 'e')]))
    expect(bad.errors.some(e => e.nodeId === 's' && e.field === 'settings.onError')).toBe(true)
  })
})

describe('parallel branches and Merge (WP2.1)', () => {
  const fork = (mode: string, a: ReturnType<typeof node>[], b: ReturnType<typeof node>[], extra: ReturnType<typeof edge>[] = []) =>
    line([node('t', 'trigger.manual'), node('p', 'flow.parallel', { branches: ['a', 'b'] }), ...a, ...b, node('m', 'flow.merge', { mode }), node('e', 'end', { outcome: 'joined' })], [edge('t', 'out', 'p'), edge('p', 'a', a[0].id), edge('p', 'b', b[0].id), edge('m', 'out', 'e'), ...extra])
  const waits = [edge('wr', 'reply', 'm'), edge('wr', 'timeout', 'm'), edge('we', 'event', 'm'), edge('we', 'timeout', 'm')]
  const replyEvent = () => reply({ text: 'yes' })

  it('fork and join on all: both branches run, the merge hands on their last outputs, in one advance', async () => {
    start(fork('all', [node('sa', 'set', { values: { x: '1' } })], [node('sb', 'set', { values: { y: '2' } })], [edge('sa', 'out', 'm'), edge('sb', 'out', 'm')]))
    expect(await advanceRun('r1')).toEqual({ status: 'completed' })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'joined' })
    expect(db.runs.r1.context.nodes.m.branches).toEqual({ a: { x: '1' }, b: { y: '2' } })
    expect(db.branches.map(b => b.status)).toEqual(['done', 'done'])
    expect(db.steps.find(s => s.node_id === 'sa')!.branch_id).toBe(db.branches[0].id)
    expect(stepLog(db).filter(x => x.startsWith('m:'))).toEqual(['m:ok:out'])
  })

  it('on first: the first reply continues the run; the other branch is cancelled and its wait closed', async () => {
    start(fork('first', [node('wr', 'wait.reply', {})], [node('we', 'wait.event', { event: 'call.ended' })], waits))
    expect(await advanceRun('r1')).toEqual({ status: 'waiting' })
    expect(db.branches.map(b => b.status)).toEqual(['waiting', 'waiting'])
    expect(db.runs.r1.wait).toBeNull()
    expect(await emitWorkflowEvent(replyEvent())).toEqual({ resumed: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'joined' })
    expect(db.branches.map(b => `${b.exit}:${b.status}`)).toEqual(['a:done', 'b:cancelled'])
    expect(db.branches[1].wait).toBeNull()
    expect(db.runs.r1.context.nodes.m.branches).toEqual({ a: { text: 'yes' } })
  })

  it('an event resumes one branch only; on all the merge holds until the other arrives', async () => {
    start(fork('all', [node('wr', 'wait.reply', {})], [node('we', 'wait.event', { event: 'call.ended' })], waits))
    await advanceRun('r1')
    await emitWorkflowEvent(replyEvent())
    expect(db.runs.r1.status).toBe('waiting')
    expect(db.branches.map(b => `${b.exit}:${b.status}`)).toEqual(['a:arrived', 'b:waiting'])
    await emitWorkflowEvent({ kind: 'call.ended', subjectType: 'contact', subjectId: 'c1', data: {} })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'joined' })
  })

  it('the merge time limit leaves by "timeout" with what has arrived and cancels the rest', async () => {
    const g = line(
      [node('t', 'trigger.manual'), node('p', 'flow.parallel', { branches: ['a', 'b'] }), node('sa', 'set', { values: { x: '1' } }), node('we', 'wait.event', { event: 'call.ended' }), node('m', 'flow.merge', { mode: 'all', timeoutMinutes: 30 }), node('e', 'end', { outcome: 'joined' }), node('to', 'end', { outcome: 'gave-up' })],
      [edge('t', 'out', 'p'), edge('p', 'a', 'sa'), edge('p', 'b', 'we'), edge('sa', 'out', 'm'), edge('we', 'event', 'm'), edge('we', 'timeout', 'm'), edge('m', 'out', 'e'), edge('m', 'timeout', 'to')]
    )
    start(g)
    await advanceRun('r1')
    expect(db.runs.r1.wake_at).toBe(min(30).toISOString())
    vi.setSystemTime(min(31))
    await runDueWorkflows(min(31))
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'gave-up' })
    expect(db.runs.r1.context.nodes.m).toEqual({ timedOut: true, branches: { a: { x: '1' } } })
    expect(db.branches.map(b => `${b.exit}:${b.status}`)).toEqual(['a:done', 'b:cancelled'])
  })

  it('a failing branch fails the run and cancels its sibling', async () => {
    start(fork('all', [node('x', 'flow.stop', {})], [node('we', 'wait.event', { event: 'call.ended' })], [edge('we', 'event', 'm'), edge('we', 'timeout', 'm')]))
    expect(await advanceRun('r1')).toEqual({ status: 'failed' })
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'boom' })
    expect(db.branches.map(b => b.status)).toEqual(['cancelled', 'cancelled'])
  })

  describe('a branch that ends by itself, as at a message to somebody who opted out', () => {
    const send = (id: string) => node(id, 'whatsapp.template', { template: 'x' })
    const sent = (id: string) => [edge(id, 'ok', 'm'), edge(id, 'error', 'm')]
    beforeEach(() => {
      db.contacts.c1.opted_out_at = NOW.toISOString()
    })

    it('never arrives: the merge goes on with the branches that do', async () => {
      start(fork('all', [send('x')], [node('we', 'wait.event', { event: 'call.ended' })], [...sent('x'), edge('we', 'event', 'm'), edge('we', 'timeout', 'm')]))
      expect(await advanceRun('r1')).toEqual({ status: 'waiting' })
      expect(db.branches.map(b => `${b.exit}:${b.status}`)).toEqual(['a:ended', 'b:waiting'])
      await emitWorkflowEvent({ kind: 'call.ended', subjectType: 'contact', subjectId: 'c1', data: { callId: 'k1' } })
      expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'joined' })
      expect(db.runs.r1.context.nodes.m.branches).toEqual({ b: { callId: 'k1' } })
    })

    it('ends the run when no branch arrives', async () => {
      start(fork('all', [send('x')], [send('y')], [...sent('x'), ...sent('y')]))
      expect(await advanceRun('r1')).toEqual({ status: 'completed' })
      expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'opted_out' })
      expect(stepLog(db).filter(x => x.startsWith('m:'))).toEqual([])
    })
  })

  it('nested parallels join inside out', async () => {
    const g = line(
      [
        node('t', 'trigger.manual'),
        node('p', 'flow.parallel', { branches: ['a', 'b'] }),
        node('q', 'flow.parallel', { branches: ['c', 'd'] }),
        node('sc', 'set', { values: { c: '1' } }),
        node('sd', 'set', { values: { d: '1' } }),
        node('m2', 'flow.merge', { mode: 'all' }),
        node('sb', 'set', { values: { b: '1' } }),
        node('m', 'flow.merge', { mode: 'all' }),
        node('e', 'end', { outcome: 'nested' }),
      ],
      [edge('t', 'out', 'p'), edge('p', 'a', 'q'), edge('p', 'b', 'sb'), edge('q', 'c', 'sc'), edge('q', 'd', 'sd'), edge('sc', 'out', 'm2'), edge('sd', 'out', 'm2'), edge('m2', 'out', 'm'), edge('sb', 'out', 'm'), edge('m', 'out', 'e')]
    )
    expect(validateGraph(g).errors).toEqual([])
    start(g)
    expect(await advanceRun('r1')).toEqual({ status: 'completed' })
    expect(db.runs.r1.outcome).toBe('nested')
    expect(Object.keys(db.runs.r1.context.nodes.m.branches).sort()).toEqual(['a', 'b'])
  })

  it('validation refuses an edge between branches, a lone Merge and a parallel exit left open', () => {
    const crossing = fork('all', [node('wr', 'wait.reply', {})], [node('we', 'wait.event', { event: 'call.ended' })], [edge('wr', 'reply', 'we'), edge('wr', 'timeout', 'm'), edge('we', 'event', 'm'), edge('we', 'timeout', 'm')])
    expect(validateGraph(crossing).errors.some(e => /crosses/.test(e.message))).toBe(true)
    const lone = line([node('t', 'trigger.manual'), node('m', 'flow.merge', {}), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'm'), edge('m', 'out', 'e')])
    expect(validateGraph(lone).errors.some(e => /closes no/.test(e.message))).toBe(true)
    const open = line([node('t', 'trigger.manual'), node('p', 'flow.parallel', { branches: ['a', 'b'] }), node('s', 'set', { values: { a: '1' } }), node('m', 'flow.merge', {}), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'p'), edge('p', 'a', 's'), edge('s', 'out', 'm'), edge('m', 'out', 'e')])
    expect(validateGraph(open).errors.some(e => /Connect the "b" branch/.test(e.message))).toBe(true)
    expect(validateGraph(fork('all', [node('sa', 'set', { values: { x: '1' } })], [node('sb', 'set', { values: { y: '2' } })], [edge('sa', 'out', 'm'), edge('sb', 'out', 'm')])).errors).toEqual([])
  })

  it('a run that never forks takes the old path: no branch rows, no marker, no branch writes', async () => {
    start(line([node('t', 'trigger.manual'), node('w', 'wait.reply', {}), node('e', 'end', { outcome: 'plain' })], [edge('t', 'out', 'w'), edge('w', 'reply', 'e')]))
    await advanceRun('r1')
    await emitWorkflowEvent(reply({ text: 'x' }))
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'plain' })
    expect(db.branches).toEqual([])
    expect(db.runs.r1.context._branched).toBeUndefined()
    expect(db.statements.some(x => /^(INSERT INTO|UPDATE) workflow_run_branches/.test(x))).toBe(false)
  })
})

describe('a resume that parks the node again (C10)', () => {
  const graph = () => line([node('t', 'trigger.manual'), node('ask', 'ask', {}), node('e', 'end', { outcome: 'answered' })], [edge('t', 'out', 'ask'), edge('ask', 'out', 'e')])
  const call = { kind: 'call.ended' as const, subjectType: 'contact' as const, subjectId: 'c1', data: {} }

  it('waits twice more on the same node, then takes its next edge', async () => {
    start(graph())
    await advanceRun('r1')
    for (let i = 0; i < 2; i++) {
      expect(await emitWorkflowEvent(call)).toEqual({ resumed: 1 })
      expect(db.runs.r1).toMatchObject({ status: 'waiting', wake_at: '2026-12-02T09:00:00.000Z', current_node_id: 'ask' })
      expect(db.runs.r1.wait).toMatchObject({ nodeId: 'ask', event: 'call.ended', since: NOW.toISOString() })
    }
    expect(stepLog(db).filter(x => x.startsWith('ask:waiting'))).toHaveLength(3)
    await emitWorkflowEvent(call)
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'answered' })
  })

  it('also on the timeout path: the wait is replaced, not dropped', async () => {
    start(graph())
    await advanceRun('r1')
    await runDueWorkflows(min(150))
    expect(db.runs.r1).toMatchObject({ status: 'waiting', wake_at: '2026-12-02T09:00:00.000Z' })
  })
})

describe('workflow.finished (C9)', () => {
  it("carries the End result and goes to the parent run's subject", async () => {
    const stored: any[][] = []
    h.pool = makePool(db, (sql, p) => {
      if (sql.startsWith('SELECT subject_type, subject_id FROM workflow_runs WHERE id')) return { rows: [{ subject_type: 'contact', subject_id: 'c9' }] }
      if (sql.startsWith('INSERT INTO workflow_events')) stored.push(p)
      return { rows: [] }
    })
    start(line([node('t', 'trigger.manual'), node('a', 'answer', {})], [edge('t', 'out', 'a')]), { parent_run_id: 'p1' })
    await advanceRun('r1')
    expect(db.runs.r1.context.result).toEqual({ x: 1 })
    expect(stored).toHaveLength(1)
    expect(stored[0][0]).toBe('workflow.finished')
    expect(stored[0][2]).toBe('c9')
    expect(stored[0][4]).toBe('finished:r1')
    expect(JSON.parse(stored[0][3])).toMatchObject({ runId: 'r1', parentRunId: 'p1', status: 'completed', outcome: 'ok', result: { x: 1 } })
  })
})
