// @vitest-environment node
//
// How the engine behaves when things go wrong around a node: loops, graphs that no longer match the manifest, contacts
// that change mid-run, a worker that dies, two events for one run. The tests marked `it.fails` describe a gap in engine.ts
// that is written up in docs/plans/WORKFLOW_NODES_AUDIT.md; once the fix there is applied, delete the `.fails`.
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
}))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => h.pool }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: (...a: unknown[]) => h.suppressed(...a) }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: (...a: unknown[]) => h.state(...a) }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ phoneBusy: (...a: unknown[]) => h.phoneBusy(...a) }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/store/triggers', () => ({ findTriggerCandidates: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes', () => ({ NODE_EXECUTORS: h.executors }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ NIL_UUID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({
  getWorkflowRow: async (id: string) => h.workflows.get(id) ?? null,
  getVersion: async (id: string) => h.versions.get(id) ?? null,
  toWorkflow: (r: unknown) => r,
}))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ toRun: (r: unknown) => ({ ...(r as object) }), startRun: vi.fn(), upsertWorkflowContact: vi.fn() }))

import { advanceRun, emitWorkflowEvent, runDueWorkflows } from '@controller/lib/outreach/workflows/engine'
import { MAX_STEPS_PER_ADVANCE, MAX_STEPS_PER_RUN, type WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const NOW = new Date('2026-12-02T06:00:00.000Z')
const min = (n: number) => new Date(NOW.getTime() + n * 60_000)
const CONTACT = { id: 'c1', phone: '+919876543210', status: 'interested', kind: 'lead', opted_out_at: null, handoff_at: null, owner_name: 'Ravi', business_name: 'Sharma Sweets', extra: {} }

let db: FakeDb
const reply = (data: Record<string, unknown> = {}) => ({ kind: 'whatsapp.reply' as const, subjectType: 'contact' as const, subjectId: 'c1', data })

function publish(graph: WorkflowGraph, wfId = 'w1', versionId = 'v1') {
  h.workflows.set(wfId, { id: wfId, slug: wfId, scope: 'outreach', audience: 'lead', status: 'active', current_version_id: versionId, draft_graph: graph })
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
  })
})
afterEach(() => vi.useRealTimers())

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
      if (sql.replace(/\s+/g, ' ').startsWith('UPDATE workflow_runs SET lease_until = $2, updated_at = now() WHERE id = $1') && ++claims === 2) await gate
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
