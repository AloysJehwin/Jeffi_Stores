// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  pool: null as any,
  executors: {} as Record<string, any>,
  workflows: new Map<string, any>(),
  versions: new Map<string, any>(),
  state: vi.fn(),
  suppressed: vi.fn(),
  phoneBusy: vi.fn(),
  startRun: vi.fn(),
  upsert: vi.fn(),
  find: vi.fn(),
}))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => h.pool }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: (...a: unknown[]) => h.suppressed(...a) }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: (...a: unknown[]) => h.state(...a) }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ phoneHolder: async (...a: unknown[]) => ((await h.phoneBusy(...a)) ? { kind: 'agent_run', id: 'run0', status: 'active', what: null, since: '2026-01-01T00:00:00.000Z' } : null), SHOWCASE_PROGRAM: 'showcase-offer', contactProgram: () => 'store' }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/store/triggers', () => ({ findTriggerCandidates: (...a: unknown[]) => h.find(...a) }))
vi.mock('@controller/lib/outreach/workflows/nodes', () => ({ NODE_EXECUTORS: h.executors }))
vi.mock('@controller/lib/outreach/workflows/library/registry', () => ({ executorOf: (t: string) => h.executors[t] ?? null }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ NIL_UUID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({
  getWorkflowRow: async (id: string) => h.workflows.get(id) ?? null,
  getVersion: async (id: string) => h.versions.get(id) ?? null,
  toWorkflow: (r: unknown) => r,
}))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({
  toRun: (r: unknown) => ({ ...(r as object) }),
  startRun: (...a: unknown[]) => h.startRun(...a),
}))
vi.mock('@controller/lib/outreach/workflows/recipient', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/workflows/recipient')>()), upsertRecipient: (...a: unknown[]) => h.upsert(...a) }))

import { advanceRun, emitWorkflowEvent, emitSiteEvent, findWaitingContactByPhone, runDueWorkflows, startEventTriggeredRuns } from '@controller/lib/outreach/workflows/engine'
import { execute, retryable } from '@controller/lib/outreach/workflows/engine/execute'
import { drainInbox } from '@controller/lib/outreach/workflows/inbox'
import { MAX_STEPS_PER_ADVANCE, MAX_STEPS_PER_RUN, type WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const NOW = new Date('2026-12-02T06:00:00.000Z')
const min = (n: number) => new Date(NOW.getTime() + n * 60_000)
const iso = (d: Date) => d.toISOString()

interface Db {
  runs: Record<string, any>
  steps: any[]
  contacts: Record<string, any>
  liveCall: boolean
  active: any[]
  listContacts: any[]
  known: string[]
  events: any[]
  tick: number
  statements: string[]
}

let db: Db

function makePool(d: Db) {
  const q = vi.fn(async (sql: string, p: any[] = []) => {
    const s = sql.replace(/\s+/g, ' ').trim()
    d.statements.push(s)
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(s)) return { rows: [] }
    if (s.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [] }
    if (s.startsWith("SELECT 'call' AS kind,")) return { rows: d.liveCall && p[1] !== 'call0' ? [{ kind: 'call', id: 'call0', since: '2026-01-01T00:00:00.000Z' }] : [] }
    if (s.startsWith('SELECT * FROM outreach_contacts WHERE id')) return { rows: d.contacts[p[0]] ? [d.contacts[p[0]]] : [] }
    if (s.startsWith('SELECT status, opted_out_at FROM outreach_contacts WHERE phone')) return { rows: Object.values(d.contacts).filter((c: any) => c.phone === p[0]).map((c: any) => ({ status: c.status, opted_out_at: c.opted_out_at ?? null })) }
    if (s.startsWith('SELECT showcase_site_id')) return { rows: [{ showcase_site_id: 'site-1' }] }
    if (s.startsWith('SELECT c.* FROM outreach_contacts c JOIN workflow_runs w')) {
      const waiting = Object.values(d.runs).find((r: any) => r.status === 'waiting' && r.wait?.event === 'whatsapp.reply')
      return { rows: waiting ? [d.contacts[waiting.subject_id]] : [] }
    }
    if (s.startsWith('UPDATE workflow_runs SET lease_until = $2, lease_token = $5::uuid, updated_at = now() WHERE id = $1')) {
      const r = d.runs[p[0]]
      const open = r && (r.status === 'running' || r.status === 'waiting')
      if (!open || (r.lease_until && new Date(r.lease_until) >= p[2])) return { rows: [] }
      r.lease_until = p[1]
      r.lease_token = p[4]
      return { rows: [{ ...r }] }
    }
    // A poison run's back-off, fenced by the token.
    if (s.startsWith('UPDATE workflow_runs SET lease_until = $2, advance_errors = $3')) {
      const r = d.runs[p[0]]
      if (!r || !['running', 'waiting'].includes(r.status) || r.lease_token !== p[4]) return { rows: [], rowCount: 0 }
      Object.assign(r, { lease_until: p[1], advance_errors: p[2], last_advance_error: p[3] })
      return { rows: [], rowCount: 1 }
    }
    // The heartbeat: renews only while the run is open and the token is still the caller's.
    if (s.startsWith('UPDATE workflow_runs SET lease_until = $2 WHERE id = $1')) {
      const r = d.runs[p[0]]
      if (s.includes('lease_token')) {
        if (!r || !['running', 'waiting'].includes(r.status) || r.lease_token !== p[2]) return { rows: [], rowCount: 0 }
        r.lease_until = p[1]
        return { rows: [{ id: r.id }], rowCount: 1 }
      }
      r.lease_until = p[1]
      return { rows: [] }
    }
    if (s.startsWith('SELECT status, lease_token FROM workflow_runs WHERE id')) return { rows: d.runs[p[0]] ? [{ status: d.runs[p[0]].status, lease_token: d.runs[p[0]].lease_token }] : [] }
    if (s.startsWith('UPDATE workflow_runs SET lease_until = NULL WHERE id = $1')) {
      d.runs[p[0]].lease_until = null
      return { rows: [] }
    }
    if (s.startsWith('UPDATE workflow_runs SET status = $2, current_node_id = $3')) {
      // The save is fenced by the token claim() handed out (WP1.1): a writer that lost the lease gets no row.
      if (s.includes('lease_token = $13') && d.runs[p[0]].lease_token !== p[12]) return { rows: [], rowCount: 0 }
      Object.assign(d.runs[p[0]], {
        status: p[1],
        current_node_id: p[2],
        context: JSON.parse(p[3]),
        wait: p[4] ? JSON.parse(p[4]) : null,
        wake_at: p[5],
        steps: p[6],
        outcome: p[7],
        error: p[8],
        finished_at: p[9],
        lease_until: p[10],
        advance_errors: 0,
        last_advance_error: null,
        updated_at: new Date(d.tick++).toISOString(),
      })
      return { rows: [] }
    }
    if (s.startsWith('INSERT INTO workflow_steps')) {
      if (d.runs[p[0]]?.lease_token !== p[11]) return { rows: [], rowCount: 0 }
      d.steps.push({ run_id: p[0], node_id: p[1], node_type: p[2], status: p[3], port: p[4], input: p[5] && JSON.parse(p[5]), output: p[6] && JSON.parse(p[6]), error: p[7] })
      return { rows: [] }
    }
    if (s.startsWith("SELECT * FROM workflow_runs WHERE subject_type = 'contact'")) {
      const rows = Object.values(d.runs).filter((r: any) => r.subject_id === p[0] && r.status === 'waiting' && r.wait?.event === p[1])
      return { rows: rows.sort((a: any, b: any) => (a.updated_at < b.updated_at ? 1 : -1)).map((r: any) => ({ ...r })) }
    }
    if (s.startsWith("SELECT * FROM workflow_runs WHERE ((subject_type = 'none'")) {
      const rows = Object.values(d.runs).filter(
        (r: any) =>
          r.status === 'waiting' && (r.wait?.event === p[0] || r.wait?.events?.includes(p[0])) &&
          ((r.subject_type === 'none' && r.subject_id == null) || r.wait?.match?.runId === p[1] || r.wait?.match?.parentRunId === p[2])
      )
      return { rows: rows.map((r: any) => ({ ...r })) }
    }
    // A forked run's waits live on its branch rows (WP2.1); no run here forks.
    if (s.startsWith('SELECT r.*, b.id AS branch_id') && s.includes('FROM workflow_run_branches b')) return { rows: [] }
    if (s.startsWith("SELECT * FROM workflow_runs WHERE status IN ('running', 'waiting')")) {
      const rows = Object.values(d.runs).filter((r: any) => {
        const open = r.status === 'running' || r.status === 'waiting'
        const free = !r.lease_until || new Date(r.lease_until) < p[0]
        const wake = (r.wake_at && new Date(r.wake_at) <= p[0]) || (r.status === 'running' && !r.wake_at)
        return open && free && wake
      })
      return { rows: rows.map((r: any) => ({ ...r })) }
    }
    // The event inbox (workflow_events).
    if (s.startsWith('INSERT INTO workflow_events')) {
      if (p[4] && d.events.some(e => e.dedupe_key === p[4])) return { rows: [] }
      const e = { id: String(d.events.length + 1), kind: p[0], subject_type: p[1], subject_id: p[2], data: JSON.parse(p[3]), dedupe_key: p[4], status: 'pending', run_id: null, attempts: 0, next_attempt_at: p[5], created_at: p[6] }
      d.events.push(e)
      return { rows: [{ id: e.id }] }
    }
    if (s.startsWith("UPDATE workflow_events SET status = 'delivered'")) {
      Object.assign(d.events.find(e => e.id === p[0]), { status: 'delivered', run_id: p[1], delivered_at: p[2] })
      return { rows: [] }
    }
    if (s.startsWith('UPDATE workflow_events SET status = CASE')) {
      const e = d.events.find(x => x.id === p[0])
      if (['pending', 'unmatched'].includes(e.status)) Object.assign(e, { status: e.attempts + 1 >= p[3] ? 'expired' : 'pending', attempts: e.attempts + 1, next_attempt_at: p[2], run_id: p[1] ?? e.run_id })
      return { rows: [] }
    }
    if (s.startsWith("UPDATE workflow_events SET status = 'unmatched'")) {
      const e = d.events.find(x => x.id === p[0])
      if (['pending', 'unmatched'].includes(e.status)) Object.assign(e, { status: 'unmatched', attempts: e.attempts + 1, next_attempt_at: new Date(new Date(e.created_at).getTime() + p[1] * 1000) })
      return { rows: [] }
    }
    if (s.startsWith("UPDATE workflow_events SET status = 'expired'")) {
      const gone = d.events.filter(e => e.status === 'unmatched' && new Date(e.next_attempt_at) <= p[0])
      gone.forEach(e => (e.status = 'expired'))
      return { rows: [], rowCount: gone.length }
    }
    if (s.startsWith('UPDATE workflow_events SET next_attempt_at = $2 WHERE id IN')) {
      const due = d.events.filter(e => e.status === 'pending' && new Date(e.next_attempt_at) <= p[0])
      due.forEach(e => (e.next_attempt_at = p[1]))
      return { rows: due.map(e => ({ ...e })) }
    }
    if (s.startsWith('SELECT e.* FROM workflow_events e')) {
      const rows = d.events.filter(
        e =>
          e.status === 'unmatched' && new Date(e.next_attempt_at) > p[0] &&
          Object.values(d.runs).some((r: any) => r.status === 'waiting' && r.subject_id === e.subject_id && (r.wait?.event === e.kind || r.wait?.events?.includes(e.kind)) && r.wait?.since && new Date(r.wait.since) <= new Date(e.created_at))
      )
      return { rows: rows.map(e => ({ ...e })) }
    }
    if (s.startsWith('SELECT w.*, v.graph AS version_graph')) return { rows: d.active }
    if (s.startsWith('SELECT c.id, c.phone, c.business_name')) return { rows: d.listContacts }
    if (s.startsWith('SELECT source_ref FROM workflow_runs')) return { rows: d.known.map(source_ref => ({ source_ref })) }
    throw new Error(`fake db: unexpected SQL ${s.slice(0, 90)}`)
  })
  return { query: q, connect: async () => ({ query: q, release: vi.fn() }) }
}

const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 } })
const edge = (from: string, fromPort: string, to: string) => ({ id: `${from}.${fromPort}.${to}`, from, fromPort, to })

const CONTACT = { id: 'c1', phone: '+919876543210', status: 'interested', kind: 'lead', opted_out_at: null, handoff_at: null, owner_name: 'Ravi', business_name: 'Sharma Sweets', extra: {} }

function addWorkflow(graph: WorkflowGraph, wfId = 'w1', versionId = 'v1') {
  h.workflows.set(wfId, { id: wfId, slug: wfId, scope: 'outreach', status: 'active', current_version_id: versionId, draft_graph: graph })
  h.versions.set(versionId, { id: versionId, workflow_id: wfId, version: 1, graph })
}

function addRun(runId = 'r1', wfId = 'w1', versionId = 'v1', over: Record<string, unknown> = {}) {
  const trigger = h.versions.get(versionId).graph.nodes.find((n: any) => n.type.startsWith('trigger.'))
  db.runs[runId] = {
    id: runId, workflow_id: wfId, version_id: versionId, subject_type: 'contact', subject_id: 'c1', status: 'running', current_node_id: trigger.id,
    context: { trigger: { kind: trigger.type, data: {} }, vars: {}, nodes: {} }, wait: null, wake_at: null, lease_until: null, source: 'manual', source_ref: null,
    outcome: null, error: null, steps: 0, started_at: iso(NOW), updated_at: new Date(db.tick++).toISOString(), finished_at: null, ...over,
  }
  return db.runs[runId]
}

const start = (id = 'r1') => advanceRun(id)
const stepStatuses = () => db.steps.map(s => `${s.node_id}:${s.status}${s.port ? ':' + s.port : ''}`)

const line = (nodes: ReturnType<typeof node>[], edges: ReturnType<typeof edge>[]): WorkflowGraph => ({ nodes, edges })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  db = { runs: {}, steps: [], contacts: { c1: { ...CONTACT } }, liveCall: false, active: [], listContacts: [], known: [], events: [], tick: 1_800_000_000_000, statements: [] }
  h.pool = makePool(db)
  h.workflows.clear()
  h.versions.clear()
  h.state.mockResolvedValue({ enabled: true })
  h.suppressed.mockResolvedValue(false)
  h.phoneBusy.mockResolvedValue(false)
  h.startRun.mockResolvedValue({ skipped: 'x' })
  h.upsert.mockResolvedValue({ id: 'c9' })
  h.find.mockResolvedValue([])
  for (const k of Object.keys(h.executors)) delete h.executors[k]
  Object.assign(h.executors, {
    'trigger.manual': { execute: async () => ({ kind: 'next', port: 'out', output: {} }) },
    'trigger.list': { execute: async () => ({ kind: 'next', port: 'out', output: {} }) },
    set: { execute: vi.fn(async (ctx: any) => ({ kind: 'next', port: 'out', vars: ctx.config.values, output: ctx.config.values })) },
    end: { execute: vi.fn(async (ctx: any) => ({ kind: 'end', outcome: String(ctx.config.outcome) })) },
    'wait.reply': {
      execute: async () => ({ kind: 'wait', wait: { event: 'whatsapp.reply', match: {}, timeoutAt: '2026-12-02T08:00:00.000Z' } }),
      resume: (_c: unknown, ev: any) => (ev === 'timeout' ? { port: 'timeout', output: { timedOut: true } } : { port: 'reply', output: { text: ev.data.text } }),
    },
    'wait.event': {
      execute: async () => ({ kind: 'wait', wait: { event: 'call.ended', match: { callId: 'a' }, timeoutAt: null } }),
      resume: (_c: unknown, ev: any) => (ev === 'timeout' ? { port: 'timeout' } : { port: 'event', output: ev.data }),
    },
    delay: { execute: vi.fn(async (ctx: any) => ({ kind: 'delay', until: iso(new Date(ctx.now.getTime() + 60 * 60_000)) })) },
    'whatsapp.template': { execute: vi.fn(async () => ({ kind: 'next', port: 'ok', output: { sent: true } })) },
    'ai.agent': { execute: vi.fn(async () => ({ kind: 'next', port: 'done', output: {} })) },
  })
})
afterEach(() => vi.useRealTimers())

const straight = () =>
  line([node('t', 'trigger.manual'), node('s', 'set', { values: { x: '1' } }), node('e', 'end', { outcome: 'done-{{vars.x}}' })], [edge('t', 'out', 's'), edge('s', 'out', 'e')])

describe('advanceRun', () => {
  it('runs a straight line to its end, saving every step', async () => {
    addWorkflow(straight())
    addRun()
    expect(await start()).toEqual({ status: 'completed' })
    const r = db.runs.r1
    expect(r).toMatchObject({ status: 'completed', outcome: 'done-1', current_node_id: 'e', steps: 3, lease_until: null })
    expect(r.context.vars).toEqual({ x: '1' })
    expect(r.finished_at).toBeTruthy()
    expect(stepStatuses()).toEqual(['t:ok:out', 's:ok:out', 'e:ok'])
  })

  it('renders the config from the run and fills manifest defaults', async () => {
    addWorkflow(line([node('t', 'trigger.manual'), node('e', 'end', {})], [edge('t', 'out', 'e')]))
    addRun()
    await start()
    expect(db.runs.r1.outcome).toBe('done')
  })

  it('completes with outcome done when the exit taken has no edge', async () => {
    addWorkflow(line([node('t', 'trigger.manual'), node('s', 'set', { values: { a: '1' } })], [edge('t', 'out', 's')]))
    addRun()
    await start()
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'done' })
  })

  it('parks on a wait; an event of the right kind resumes it and the reply is {{nodes.last_reply.*}}', async () => {
    addWorkflow(
      line([node('t', 'trigger.manual'), node('w', 'wait.reply', { timeoutMinutes: 120 }), node('e', 'end', { outcome: '{{nodes.last_reply.text}}' })], [edge('t', 'out', 'w'), edge('w', 'reply', 'e')])
    )
    addRun()
    expect(await start()).toEqual({ status: 'waiting' })
    expect(db.runs.r1).toMatchObject({ status: 'waiting', current_node_id: 'w', wake_at: '2026-12-02T08:00:00.000Z', lease_until: null })
    expect(db.runs.r1.wait).toEqual({ event: 'whatsapp.reply', match: {}, timeoutAt: '2026-12-02T08:00:00.000Z', nodeId: 'w', since: '2026-12-02T06:00:00.000Z' })
    expect(stepStatuses()).toEqual(['t:ok:out', 'w:waiting'])

    expect(await emitWorkflowEvent({ kind: 'call.ended', subjectType: 'contact', subjectId: 'c1', data: {} })).toEqual({ resumed: 0 })
    expect(await emitWorkflowEvent({ kind: 'whatsapp.reply', subjectType: 'contact', subjectId: 'c1', data: { text: 'hello' } })).toEqual({ resumed: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'hello', wait: null, wake_at: null })
    expect(db.runs.r1.context.nodes.last_reply).toEqual({ text: 'hello' })
    expect(stepStatuses()).toEqual(['t:ok:out', 'w:waiting', 'w:ok:reply', 'e:ok'])
  })

  it('only resumes a wait whose match keys equal the event data', async () => {
    addWorkflow(line([node('t', 'trigger.manual'), node('w', 'wait.event', { event: 'call.ended' }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'w'), edge('w', 'event', 'e')]))
    addRun()
    await start()
    const ev = (callId: string) => ({ kind: 'call.ended' as const, subjectType: 'contact' as const, subjectId: 'c1', data: { callId } })
    expect(await emitWorkflowEvent(ev('b'))).toEqual({ resumed: 0 })
    expect(db.runs.r1.status).toBe('waiting')
    expect(await emitWorkflowEvent(ev('a'))).toEqual({ resumed: 1 })
    expect(db.runs.r1.status).toBe('completed')
  })

  it('resumes only the newest wait when several runs wait for the same event', async () => {
    const g = line([node('t', 'trigger.manual'), node('w', 'wait.reply', {}), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'w'), edge('w', 'reply', 'e')])
    addWorkflow(g, 'w1', 'v1')
    addWorkflow(g, 'w2', 'v2')
    addRun('old', 'w1', 'v1')
    addRun('new', 'w2', 'v2')
    await start('old')
    await start('new')
    expect(await emitWorkflowEvent({ kind: 'whatsapp.reply', subjectType: 'contact', subjectId: 'c1', data: { text: 'hi' } })).toEqual({ resumed: 1 })
    expect(db.runs.new.status).toBe('completed')
    expect(db.runs.old.status).toBe('waiting')
  })

  it('never throws out of emitWorkflowEvent', async () => {
    h.pool = { query: vi.fn().mockRejectedValue(new Error('db down')) }
    expect(await emitWorkflowEvent({ kind: 'whatsapp.reply', subjectType: 'contact', subjectId: 'c1', data: {} })).toEqual({ resumed: 0 })
    expect(await emitWorkflowEvent({ kind: 'webhook', subjectType: 'order', subjectId: 'o1', data: {} })).toEqual({ resumed: 0 })
    expect(await emitSiteEvent('c1', 'site.ready')).toEqual({ resumed: 0 })
  })

  it('emitSiteEvent carries the contact’s site id', async () => {
    addWorkflow(line([node('t', 'trigger.manual'), node('w', 'wait.event', { event: 'site.ready' }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'w'), edge('w', 'event', 'e')]))
    addRun()
    h.executors['wait.event'].execute = async () => ({ kind: 'wait', wait: { event: 'site.ready', match: {}, timeoutAt: null } })
    await start()
    expect(await emitSiteEvent('c1', 'site.ready', { ok: true })).toEqual({ resumed: 1 })
    expect(db.runs.r1.context.nodes.w).toEqual({ siteId: 'site-1', ok: true })
  })
})

describe('delays', () => {
  const delayed = () => line([node('t', 'trigger.manual'), node('d', 'delay', { minutes: 60 }), node('e', 'end', { outcome: 'after' })], [edge('t', 'out', 'd'), edge('d', 'out', 'e')])

  it('holds the run until the time, then continues from the node after the delay', async () => {
    addWorkflow(delayed())
    addRun()
    expect(await start()).toEqual({ status: 'waiting' })
    expect(db.runs.r1).toMatchObject({ status: 'waiting', wait: null, wake_at: iso(min(60)), current_node_id: 'e' })

    expect(await runDueWorkflows(min(30))).toMatchObject({ resumed: 0, timedOut: 0 })
    expect(db.runs.r1.status).toBe('waiting')
    expect(await runDueWorkflows(min(61))).toMatchObject({ resumed: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'after' })
  })

  it('does not wait when the time has already come', async () => {
    addWorkflow(delayed())
    h.executors.delay.execute = async () => ({ kind: 'delay', until: iso(min(-5)) })
    addRun()
    expect(await start()).toEqual({ status: 'completed' })
  })

  it('a delay with nothing after it ends the run', async () => {
    addWorkflow(line([node('t', 'trigger.manual'), node('d', 'delay', { minutes: 60 })], [edge('t', 'out', 'd')]))
    addRun()
    expect(await start()).toEqual({ status: 'completed' })
    expect(db.runs.r1.outcome).toBe('done')
  })
})

describe('timeouts', () => {
  const g = () =>
    line(
      [node('t', 'trigger.manual'), node('w', 'wait.reply', {}), node('ok', 'end', { outcome: 'replied' }), node('late', 'end', { outcome: 'timeout' })],
      [edge('t', 'out', 'w'), edge('w', 'reply', 'ok'), edge('w', 'timeout', 'late')]
    )

  it('the cron times a wait out through the node’s timeout exit once its time has passed', async () => {
    addWorkflow(g())
    addRun()
    await start()
    expect(await runDueWorkflows(min(60))).toMatchObject({ timedOut: 0 })
    expect(db.runs.r1.status).toBe('waiting')
    expect(await runDueWorkflows(min(130))).toMatchObject({ timedOut: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'timeout' })
  })

  it('leaves a run alone while another caller holds its lease', async () => {
    addWorkflow(g())
    addRun('r1', 'w1', 'v1', { status: 'waiting', current_node_id: 'w', wait: { event: 'whatsapp.reply', match: {}, timeoutAt: iso(min(-1)), nodeId: 'w' }, wake_at: iso(min(-1)), lease_until: min(5) })
    expect(await runDueWorkflows(NOW)).toMatchObject({ timedOut: 0, resumed: 0 })
    expect(db.runs.r1.status).toBe('waiting')
  })
})

describe('the gate for channel nodes', () => {
  const g = () => line([node('t', 'trigger.manual'), node('m', 'whatsapp.template', { template: 'details_needed' }), node('e', 'end', { outcome: 'sent' })], [edge('t', 'out', 'm'), edge('m', 'ok', 'e')])

  it('ends opted_out for an opted-out, suppressed or number-suppressed contact, without sending', async () => {
    for (const make of [() => (db.contacts.c1.opted_out_at = '2026-12-01'), () => (db.contacts.c1.status = 'suppressed'), () => h.suppressed.mockResolvedValue(true)]) {
      db = { ...db, runs: {}, steps: [], contacts: { c1: { ...CONTACT } } }
      h.pool = makePool(db)
      h.suppressed.mockResolvedValue(false)
      make()
      addWorkflow(g())
      addRun()
      await start()
      expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'opted_out' })
    }
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })

  it('ends handed_off for a contact the team has taken over', async () => {
    db.contacts.c1.handoff_at = '2026-12-01'
    addWorkflow(g())
    addRun()
    await start()
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'handed_off' })
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })

  it('holds the node 30 minutes while the program is off, logs it once, and goes on when it is back', async () => {
    h.state.mockResolvedValue({ enabled: false })
    addWorkflow(g())
    addRun()
    expect(await start()).toEqual({ status: 'waiting' })
    expect(db.runs.r1).toMatchObject({ status: 'waiting', current_node_id: 'm', wake_at: iso(min(30)), steps: 1 })
    expect(stepStatuses()).toEqual(['t:ok:out', 'm:blocked'])

    await runDueWorkflows(min(31))
    expect(db.runs.r1).toMatchObject({ status: 'waiting', current_node_id: 'm' })
    expect(stepStatuses().filter(s => s === 'm:blocked')).toHaveLength(1)
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()

    h.state.mockResolvedValue({ enabled: true })
    await runDueWorkflows(min(70))
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'sent' })
    expect(h.executors['whatsapp.template'].execute).toHaveBeenCalledTimes(1)
  })

  it('takes the error path once a node has been blocked longer than its maxBlockedMinutes', async () => {
    h.state.mockResolvedValue({ enabled: false })
    const m = { ...node('m', 'whatsapp.template', { template: 'details_needed' }), settings: { maxBlockedMinutes: 60 } }
    addWorkflow(line([node('t', 'trigger.manual'), m, node('e', 'end', { outcome: 'sent' }), node('f', 'end', { outcome: 'gave_up' })], [edge('t', 'out', 'm'), edge('m', 'ok', 'e'), edge('m', 'error', 'f')]))
    addRun()
    await start()
    expect(db.runs.r1.context.nodes.m).toMatchObject({ blocked: 'program_disabled', blockedN: 1 })
    vi.setSystemTime(min(31))
    await runDueWorkflows(min(31))
    expect(db.runs.r1.context.nodes.m).toMatchObject({ blocked: 'program_disabled', blockedN: 2, blockedSince: NOW.toISOString() })
    expect(db.runs.r1).toMatchObject({ status: 'waiting', current_node_id: 'm' })
    vi.setSystemTime(min(62))
    await runDueWorkflows(min(62))
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'gave_up' })
    expect(db.steps.find(x => x.node_id === 'm' && x.status === 'error')).toMatchObject({ error: 'blocked_too_long:program_disabled' })
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })

  it('with live outreach off, a test number is still reached', async () => {
    h.state.mockResolvedValue({ enabled: false, test_numbers: ['+919876543210'] })
    addWorkflow(g())
    addRun()
    await start()
    expect(h.executors['whatsapp.template'].execute).toHaveBeenCalledTimes(1)
  })

  it('takes the per-phone lock around the node and runs it', async () => {
    addWorkflow(g())
    addRun()
    await start()
    expect(db.statements).toContain('SELECT pg_advisory_xact_lock(hashtext($1))')
    expect(db.statements.indexOf('BEGIN')).toBeLessThan(db.statements.indexOf('COMMIT'))
    expect(h.phoneBusy).not.toHaveBeenCalled()
  })

  it('holds a message node 5 minutes while a call is live', async () => {
    db.liveCall = true
    addWorkflow(g())
    addRun()
    await start()
    expect(db.runs.r1).toMatchObject({ status: 'waiting', current_node_id: 'm', wake_at: iso(min(5)) })
    expect(db.statements).toContain('ROLLBACK')
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })

  it("a live call does not hold back its own agent's message, only one from elsewhere", async () => {
    db.liveCall = true
    const send = (callId: string) =>
      execute({ run: { id: 'r1', context: {} }, node: node('m', 'whatsapp.template'), config: {}, contact: { ...CONTACT }, scope: {}, signal: new AbortController().signal, liveCall: { id: callId } } as any, { channel: true } as any)
    expect(await send('call0')).toMatchObject({ kind: 'next', port: 'ok' })
    expect(await send('call9')).toMatchObject({ kind: 'delay', blocked: true, reason: 'phone_busy' })
    expect(h.executors['whatsapp.template'].execute).toHaveBeenCalledTimes(1)
  })

  it('an SMS is held back on every live call, also its own: nobody was asked for a yes to it', async () => {
    db.liveCall = true
    h.executors.sms = { execute: vi.fn(async () => ({ kind: 'next', port: 'ok' })) }
    const ctx = { run: { id: 'r1', context: {} }, node: node('m', 'sms'), config: {}, contact: { ...CONTACT }, scope: {}, signal: new AbortController().signal, liveCall: { id: 'call0' } }
    expect(await execute(ctx as any, { channel: true } as any)).toMatchObject({ kind: 'delay', blocked: true, reason: 'phone_busy' })
    expect(h.executors.sms.execute).not.toHaveBeenCalled()
  })

  it('holds an agent node 5 minutes while a job or agent run holds the phone', async () => {
    h.phoneBusy.mockResolvedValue(true)
    addWorkflow(line([node('t', 'trigger.manual'), node('a', 'ai.agent', { skillId: 's1' }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'a'), edge('a', 'done', 'e')]))
    addRun()
    await start()
    expect(h.phoneBusy).toHaveBeenCalledWith('+919876543210', '00000000-0000-0000-0000-000000000000', expect.anything())
    expect(db.runs.r1).toMatchObject({ status: 'waiting', current_node_id: 'a', wake_at: iso(min(5)) })
    expect(h.executors['ai.agent'].execute).not.toHaveBeenCalled()
  })

  it('does not gate nodes that are not channel nodes', async () => {
    h.state.mockResolvedValue({ enabled: false })
    addWorkflow(straight())
    addRun()
    await start()
    expect(db.runs.r1.status).toBe('completed')
  })
})

describe('failures and caps', () => {
  it('fails the run when a node without an error exit throws', async () => {
    addWorkflow(straight())
    h.executors.set.execute = async () => {
      throw new Error('boom')
    }
    addRun()
    expect(await start()).toEqual({ status: 'failed' })
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'boom', outcome: 'failed' })
    expect(stepStatuses()).toEqual(['t:ok:out', 's:error'])
  })

  it('routes a throw to the error exit when the node has one', async () => {
    addWorkflow(line([node('t', 'trigger.manual'), node('m', 'whatsapp.template', { template: 'x' }), node('e', 'end', { outcome: 'sent' }), node('f', 'end', { outcome: 'send-failed' })], [edge('t', 'out', 'm'), edge('m', 'ok', 'e'), edge('m', 'error', 'f')]))
    h.executors['whatsapp.template'].execute = async () => {
      throw new Error('provider down')
    }
    addRun()
    await start()
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'send-failed' })
    expect(db.steps.find(s => s.node_id === 'm')).toMatchObject({ status: 'error', port: 'error', error: 'provider down' })
  })

  it('fails the run on an executor’s fail result', async () => {
    addWorkflow(straight())
    h.executors.set.execute = async () => ({ kind: 'fail', error: 'bad config' })
    addRun()
    await start()
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'bad config' })
  })

  it('fails a run whose node, workflow or contact is gone', async () => {
    addWorkflow(straight())
    addRun('a', 'w1', 'v1', { current_node_id: 'nope' })
    await start('a')
    expect(db.runs.a).toMatchObject({ status: 'failed', error: 'node_missing' })
    addRun('b')
    delete db.contacts.c1
    await start('b')
    expect(db.runs.b).toMatchObject({ status: 'failed', error: 'no_contact' })
  })

  it('stops after MAX_STEPS_PER_ADVANCE and fails at MAX_STEPS_PER_RUN, so a loop cannot spin', async () => {
    addWorkflow(
      line([node('t', 'trigger.manual'), node('a', 'set', { values: { a: '1' } }), node('b', 'set', { values: { b: '2' } })], [edge('t', 'out', 'a'), edge('a', 'out', 'b'), edge('b', 'out', 'a')])
    )
    addRun()
    expect(await start()).toEqual({ status: 'running' })
    expect(db.runs.r1.steps).toBe(MAX_STEPS_PER_ADVANCE)
    let last: { status: string } | null = { status: 'running' }
    for (let i = 0; i < 12 && last?.status === 'running'; i++) last = await start()
    expect(last).toEqual({ status: 'failed' })
    expect(db.runs.r1).toMatchObject({ status: 'failed', error: 'step_limit' })
    expect(db.runs.r1.steps).toBeGreaterThanOrEqual(MAX_STEPS_PER_RUN)
  })

  it('the cron picks a run that stopped at the step budget back up', async () => {
    addWorkflow(
      line([node('t', 'trigger.manual'), node('a', 'set', { values: { a: '1' } }), node('b', 'set', { values: { b: '2' } })], [edge('t', 'out', 'a'), edge('a', 'out', 'b'), edge('b', 'out', 'a')])
    )
    addRun()
    await start()
    const before = db.runs.r1.steps
    await runDueWorkflows(min(1))
    expect(db.runs.r1.steps).toBeGreaterThan(before)
  })
})

describe('leases', () => {
  it('does nothing for a run another caller holds, and takes it once the lease lapses', async () => {
    addWorkflow(straight())
    addRun('r1', 'w1', 'v1', { lease_until: min(5) })
    expect(await start()).toBeNull()
    expect(db.runs.r1.status).toBe('running')
    vi.setSystemTime(min(6))
    expect(await start()).toEqual({ status: 'completed' })
  })

  it('does nothing for a finished run', async () => {
    addWorkflow(straight())
    addRun('r1', 'w1', 'v1', { status: 'completed' })
    expect(await start()).toBeNull()
  })

  it('claims the lease while it works and releases it at the end', async () => {
    addWorkflow(straight())
    addRun()
    h.executors.set.execute = vi.fn(async () => {
      expect(db.runs.r1.lease_until).toBeTruthy()
      return { kind: 'next', port: 'out', output: {} }
    })
    await start()
    expect(db.runs.r1.lease_until).toBeNull()
  })

  it('backs off instead of throwing when saving fails', async () => {
    addWorkflow(straight())
    addRun()
    const real = h.pool.query
    h.pool.query = vi.fn(async (sql: string, p?: any[]) => {
      if (String(sql).startsWith('INSERT INTO workflow_steps')) throw new Error('disk full')
      return real(sql, p)
    })
    expect(await start()).toBeNull()
    expect(new Date(db.runs.r1.lease_until).getTime()).toBeGreaterThan(NOW.getTime())
  })
})

describe('workflow.finished for runs with no subject', () => {
  it('reaches the waiting parent by the child run id, whatever the parent’s subject, and a no-subject parent too', async () => {
    h.executors['wait.event'].execute = async () => ({ kind: 'wait', wait: { event: 'workflow.finished', match: { runId: 'child' }, timeoutAt: null } })
    addWorkflow(line([node('t', 'trigger.manual'), node('w', 'wait.event', {}), node('e', 'end', { outcome: 'done' })], [edge('t', 'out', 'w'), edge('w', 'event', 'e')]))
    addRun('r1', 'w1', 'v1', { subject_type: 'contact', subject_id: 'c1' })
    await start()
    expect(db.runs.r1.status).toBe('waiting')
    expect(await emitWorkflowEvent({ kind: 'workflow.finished', subjectType: 'none', subjectId: null, data: { runId: 'child', status: 'cancelled' } })).toEqual({ resumed: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'done' })
    addRun('r2', 'w1', 'v1', { subject_type: 'none', subject_id: null })
    await start('r2')
    expect(await emitWorkflowEvent({ kind: 'workflow.finished', subjectType: 'none', subjectId: null, data: { runId: 'child', status: 'cancelled' } })).toEqual({ resumed: 1 })
    expect(db.runs.r2.status).toBe('completed')
  })

  it('an event for another child leaves the parent waiting', async () => {
    h.executors['wait.event'].execute = async () => ({ kind: 'wait', wait: { event: 'workflow.finished', match: { runId: 'child' }, timeoutAt: null } })
    addWorkflow(line([node('t', 'trigger.manual'), node('w', 'wait.event', {}), node('e', 'end', { outcome: 'done' })], [edge('t', 'out', 'w'), edge('w', 'event', 'e')]))
    addRun('r1', 'w1', 'v1', { subject_type: 'contact', subject_id: 'c1' })
    await start()
    expect(await emitWorkflowEvent({ kind: 'workflow.finished', subjectType: 'none', subjectId: null, data: { runId: 'other', status: 'cancelled' } })).toEqual({ resumed: 0 })
    expect(db.runs.r1.status).toBe('waiting')
  })
})

describe('the recipient of a channel node', () => {
  const wa = (config: Record<string, unknown>) => line([node('t', 'trigger.manual'), node('m', 'whatsapp.template', { template: 'details_needed', ...config }), node('e', 'end', { outcome: 'sent' })], [edge('t', 'out', 'm'), edge('m', 'ok', 'e')])
  const noSubject = (data: Record<string, unknown>) => addRun('r1', 'w1', 'v1', { subject_type: 'none', subject_id: null, context: { trigger: { kind: 'trigger.manual', data }, vars: {}, nodes: {} } })

  it('reaches the number in the node’s To for a run with no subject, through the ledger, and gates on that row', async () => {
    h.upsert.mockResolvedValue({ id: 'c7', phone: '+919000000001', status: 'new', kind: 'lead', opted_out_at: null, handoff_at: null })
    addWorkflow(wa({ to: '{{input.phone}}' }))
    noSubject({ phone: '9000000001' })
    await start()
    expect(h.upsert).toHaveBeenCalledWith('+919000000001', { overwrite: false })
    expect(h.executors['whatsapp.template'].execute).toHaveBeenCalledTimes(1)
    expect(h.executors['whatsapp.template'].execute.mock.calls[0][0].contact.phone).toBe('+919000000001')
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'sent' })
  })

  it('a refused recipient (opted out on any program) ends the run opted_out without sending', async () => {
    h.upsert.mockResolvedValue({ id: 'c7', phone: '+919000000001', status: 'new', kind: 'lead', opted_out_at: null, handoff_at: null })
    db.contacts.other = { id: 'other', phone: '+919000000001', status: 'opted_out', opted_out_at: '2026-12-01' }
    addWorkflow(wa({ to: '+919000000001' }))
    noSubject({})
    await start()
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'opted_out' })
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })

  it('a To equal to the subject’s number does not touch the ledger; a test run overwrites the display columns', async () => {
    addWorkflow(wa({ to: '+919876543210' }))
    addRun()
    await start()
    expect(h.upsert).not.toHaveBeenCalled()
    h.upsert.mockResolvedValue({ id: 'c7', phone: '+919000000001', status: 'new', kind: 'lead', opted_out_at: null, handoff_at: null })
    h.state.mockResolvedValue({ enabled: true, test_numbers: ['+919000000001'] })
    addWorkflow(wa({ to: '+919000000001' }), 'w2', 'v2')
    addRun('r2', 'w2', 'v2', { is_test: true })
    await start('r2')
    expect(h.upsert).toHaveBeenCalledWith('+919000000001', { overwrite: true })
  })

  it('a live test fails at a To that is not a test number, sending nothing', async () => {
    h.state.mockResolvedValue({ enabled: true, test_numbers: ['+919876543210'] })
    addWorkflow(wa({ to: '+919000000001' }))
    addRun('r1', 'w1', 'v1', { is_test: true })
    await start()
    expect(db.runs.r1.status).toBe('failed')
    expect(JSON.stringify(db.runs.r1)).toContain('not_test_number')
    expect(h.upsert).not.toHaveBeenCalled()
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })

  it('a To that is not a number, on a run with no subject, fails with no_recipient', async () => {
    addWorkflow(wa({ to: 'nope' }))
    noSubject({})
    await start()
    expect(db.runs.r1.status).toBe('failed')
    expect(db.runs.r1.error).toMatch(/^no_recipient/)
    expect(h.executors['whatsapp.template'].execute).not.toHaveBeenCalled()
  })
})

describe('starting runs from the cron', () => {
  const listGraph = () => line([node('t', 'trigger.list', { listId: 'L1' }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'e')])

  it('starts a run for each new contact on an active list workflow', async () => {
    const g = listGraph()
    db.active = [{ id: 'w1', slug: 'w1', scope: 'outreach', status: 'active', version_graph: g }]
    db.listContacts = [{ id: 'c1', phone: '+919876543210', business_name: 'Sharma Sweets', city: 'Madurai', extra: { rating: 4.5 } }, { id: 'c2', phone: '+919876543211', business_name: 'Iyer Stores', extra: {} }]
    h.startRun.mockResolvedValue({ run: { id: 'rx' } })
    expect(await runDueWorkflows(NOW)).toMatchObject({ listStarted: 2 })
    expect(h.startRun).toHaveBeenCalledWith({ workflowId: 'w1', startNodeId: 't', subject: { type: 'phone', phone: '+919876543210' }, source: 'list', sourceRef: 'list:L1:c1', triggerData: { phone: '+919876543210', business_name: 'Sharma Sweets', city: 'Madurai', rating: 4.5 }, advance: false })
    expect(db.statements.find(q => q.startsWith('SELECT c.id, c.phone'))).not.toContain('c.kind')
  })

  it('maps list columns to input names with the trigger mapping, and the subject is the mapped phone input', async () => {
    const g = line([node('t', 'trigger.list', { listId: 'L1', inputs: [{ name: 'mobile', type: 'phone' }], subject: 'mobile', mapping: { mobile: 'phone', shop: 'business_name' } }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'e')])
    db.active = [{ id: 'w1', slug: 'w1', scope: 'outreach', status: 'active', version_graph: g }]
    db.listContacts = [{ id: 'c1', phone: '+919876543210', business_name: 'Sharma Sweets', extra: {} }]
    h.startRun.mockResolvedValue({ run: { id: 'rx' } })
    await runDueWorkflows(NOW)
    expect(h.startRun).toHaveBeenCalledWith(expect.objectContaining({ subject: { type: 'phone', phone: '+919876543210' }, triggerData: expect.objectContaining({ mobile: '+919876543210', shop: 'Sharma Sweets' }) }))
  })

  it('advances the runs it just started in the same tick', async () => {
    addWorkflow(straight())
    addRun()
    expect(await runDueWorkflows(NOW)).toMatchObject({ resumed: 1 })
    expect(db.runs.r1.status).toBe('completed')
  })

  it('a failing step is counted, not thrown', async () => {
    h.pool = { query: vi.fn().mockRejectedValue(new Error('db down')), connect: vi.fn() }
    expect(await runDueWorkflows(NOW)).toMatchObject({ failed: 2 })
  })

  const eventGraph = () => line([node('t', 'trigger.event', { event: 'order.placed_cod' }), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'e')])
  const cand = { sourceRef: 'JS-1', inputs: { phone: '9876543210', first_name: 'Asha', order: 'JS-1', total: 500 }, dueAt: NOW }

  it('starts a store-event run per new occurrence, keyed <event>:<order>', async () => {
    db.active = [{ id: 'w2', slug: 'cod', scope: 'outreach', status: 'active', version_graph: eventGraph() }]
    h.find.mockResolvedValue([cand])
    h.startRun.mockResolvedValue({ run: { id: 'rx' } })
    expect(await startEventTriggeredRuns(NOW)).toEqual({ workflows: 1, candidates: 1, started: 1, skipped: 0 })
    expect(h.find).toHaveBeenCalledWith(
      { event: 'order.placed', delayMinutes: 0, lookbackMinutes: 180, dedupe: null, when: { payment_method: 'cod' } },
      expect.objectContaining({ phone: expect.objectContaining({ role: 'contact' }) }),
      NOW
    )
    expect(h.upsert).toHaveBeenCalledWith('9876543210', { kind: 'shopper', display: { name: 'Asha' } })
    expect(h.startRun).toHaveBeenCalledWith({ workflowId: 'w2', startNodeId: 't', subject: { type: 'contact', id: 'c9' }, source: 'event', sourceRef: 'order.placed_cod:JS-1', triggerData: { order: 'JS-1', total: 500, phone: '9876543210', name: 'Asha' }, advance: true })
  })

  it('never starts the same occurrence twice, and polls every store-event workflow whatever its audience', async () => {
    db.active = [
      { id: 'w2', slug: 'cod', scope: 'outreach', status: 'active', version_graph: eventGraph() },
      { id: 'w3', slug: 'lead', scope: 'outreach', status: 'active', version_graph: eventGraph() },
    ]
    h.find.mockResolvedValue([cand])
    db.known = ['order.placed_cod:JS-1']
    expect(await startEventTriggeredRuns(NOW)).toEqual({ workflows: 2, candidates: 2, started: 0, skipped: 0 })
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('one workflow’s failing poll does not stop the next', async () => {
    db.active = [
      { id: 'w2', slug: 'a', scope: 'outreach', status: 'active', version_graph: eventGraph() },
      { id: 'w4', slug: 'b', scope: 'outreach', status: 'active', version_graph: eventGraph() },
    ]
    h.find.mockRejectedValueOnce(new Error('poll down')).mockResolvedValueOnce([cand])
    h.startRun.mockResolvedValue({ run: { id: 'rx' } })
    expect(await startEventTriggeredRuns(NOW)).toMatchObject({ workflows: 2, started: 1 })
  })
})

describe('findWaitingContactByPhone', () => {
  it('finds the contact of a run waiting for a reply, by normalised phone', async () => {
    addWorkflow(line([node('t', 'trigger.manual'), node('w', 'wait.reply', {}), node('e', 'end', { outcome: 'x' })], [edge('t', 'out', 'w'), edge('w', 'reply', 'e')]))
    addRun()
    await start()
    expect((await findWaitingContactByPhone('whatsapp:+919876543210'))?.id).toBe('c1')
  })

  it('is null for a bad number, no waiting run, or a failing lookup', async () => {
    expect(await findWaitingContactByPhone('12345')).toBeNull()
    expect(await findWaitingContactByPhone('+919876543210')).toBeNull()
    h.pool = { query: vi.fn().mockRejectedValue(new Error('down')) }
    expect(await findWaitingContactByPhone('+919876543210')).toBeNull()
  })
})

describe('keep waiting', () => {
  // A wait on two jobs: each event counts one, and only the last lets the run go on.
  const twoJobs = () => {
    addWorkflow(line([node('t', 'trigger.manual'), node('w', 'wait.event', { event: 'agent.finished' }), node('e', 'end', { outcome: 'all-{{nodes.w.done}}' })], [edge('t', 'out', 'w'), edge('w', 'event', 'e'), edge('w', 'timeout', 'e')]))
    h.executors['wait.event'] = {
      execute: async () => ({ kind: 'wait', wait: { event: 'agent.finished', match: { jobId: ['a', 'b'] }, timeoutAt: '2026-12-02T08:00:00.000Z' }, output: { done: 0 } }),
      resume: (ctx: any, ev: any) => {
        if (ev === 'timeout') return { keepWaiting: true, progress: { never: true } }
        const done = ((ctx.run.context.nodes.w as any)?.done ?? 0) + 1
        return done < 2 ? { keepWaiting: true, progress: { done }, match: { jobId: ['b'] } } : { port: 'event', output: { done } }
      },
    }
    addRun()
  }
  const finished = (jobId: string) => ({ kind: 'agent.finished' as const, subjectType: 'contact' as const, subjectId: 'c1', data: { jobId, status: 'completed' } })

  it('saves the progress and the narrowed match, stays parked, and exits on the last event', async () => {
    twoJobs()
    await start()
    expect(db.runs.r1.wait).toMatchObject({ event: 'agent.finished', match: { jobId: ['a', 'b'] }, nodeId: 'w' })

    expect(await emitWorkflowEvent(finished('a'))).toEqual({ resumed: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'waiting', current_node_id: 'w', lease_until: null })
    expect(db.runs.r1.wait).toMatchObject({ match: { jobId: ['b'] }, timeoutAt: '2026-12-02T08:00:00.000Z' })
    expect(db.runs.r1.context.nodes.w).toEqual({ done: 1 })
    expect(stepStatuses()).toEqual(['t:ok:out', 'w:waiting'])

    expect(await emitWorkflowEvent(finished('a'))).toEqual({ resumed: 0 })
    expect(await emitWorkflowEvent(finished('z'))).toEqual({ resumed: 0 })
    expect(await emitWorkflowEvent(finished('b'))).toEqual({ resumed: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'all-2' })
    expect(stepStatuses()).toEqual(['t:ok:out', 'w:waiting', 'w:ok:event', 'e:ok'])
  })

  it('a match list accepts any of its values', async () => {
    twoJobs()
    await start()
    expect(await emitWorkflowEvent(finished('b'))).toEqual({ resumed: 1 })
    expect(db.runs.r1.context.nodes.w).toEqual({ done: 1 })
  })

  it('ignores a keep-waiting answer to a timeout: the run is left as it was', async () => {
    twoJobs()
    await start()
    expect(await runDueWorkflows(min(500))).toMatchObject({ timedOut: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'waiting', current_node_id: 'w' })
    expect(db.runs.r1.context.nodes.w).toEqual({ done: 0 })
  })

  it('drops the event when another caller holds the run’s lease', async () => {
    twoJobs()
    await start()
    db.runs.r1.lease_until = iso(min(5))
    await emitWorkflowEvent(finished('a'))
    expect(db.runs.r1.context.nodes.w).toEqual({ done: 0 })
  })
})

describe('workflow.finished', () => {
  const parked = () => {
    addWorkflow(line([node('t', 'trigger.manual'), node('w', 'wait.event', { event: 'workflow.finished' }), node('e', 'end', { outcome: 'child-{{nodes.w.status}}' })], [edge('t', 'out', 'w'), edge('w', 'event', 'e')]), 'w1', 'v1')
    h.executors['wait.event'] = {
      execute: async () => ({ kind: 'wait', wait: { event: 'workflow.finished', match: { runId: 'child' }, timeoutAt: null } }),
      resume: (_c: unknown, ev: any) => (ev === 'timeout' ? { port: 'timeout' } : { port: 'event', output: ev.data }),
    }
    addWorkflow(straight(), 'w2', 'v2')
    addRun('r1', 'w1', 'v1')
  }

  it('a run started by a Sub-workflow node tells its parent when it finishes', async () => {
    parked()
    await start('r1')
    expect(db.runs.r1.status).toBe('waiting')
    addRun('child', 'w2', 'v2', { source_ref: 'sub:r1:w:2' })
    expect(await start('child')).toEqual({ status: 'completed' })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'child-completed' })
    expect(db.runs.r1.context.nodes.w).toMatchObject({ runId: 'child', status: 'completed', outcome: 'done-1' })
  })

  it('reports a failed child as failed', async () => {
    parked()
    addWorkflow(line([node('t', 'trigger.manual'), node('s', 'set', { values: {} })], [edge('t', 'out', 's')]), 'w2', 'v2')
    h.executors.set.execute = async () => ({ kind: 'fail', error: 'boom' })
    await start('r1')
    addRun('child', 'w2', 'v2', { source_ref: 'sub:r1:w:2' })
    await start('child')
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'child-failed' })
  })

  it('stays quiet for an ordinary run: no event lookup when it finishes', async () => {
    addWorkflow(straight())
    addRun()
    await start()
    expect(db.statements.some(s => s.startsWith("SELECT * FROM workflow_runs WHERE subject_type = 'contact'"))).toBe(false)
  })
})

describe('the event inbox (WP1.3)', () => {
  const replyGraph = () => line([node('t', 'trigger.manual'), node('w', 'wait.reply', {}), node('e', 'end', { outcome: '{{nodes.last_reply.text}}' })], [edge('t', 'out', 'w'), edge('w', 'reply', 'e')])
  const reply = (text: string, dedupeKey?: string) => ({ kind: 'whatsapp.reply' as const, subjectType: 'contact' as const, subjectId: 'c1', data: { text }, ...(dedupeKey ? { dedupeKey } : {}) })

  it('an event while the run is leased stays pending and is delivered once the lease is over', async () => {
    addWorkflow(replyGraph())
    addRun()
    await start()
    db.runs.r1.lease_until = new Date(NOW.getTime() + 60_000).toISOString()
    expect(await emitWorkflowEvent(reply('hello'))).toEqual({ resumed: 0 })
    expect(db.runs.r1.status).toBe('waiting')
    expect(db.events[0]).toMatchObject({ status: 'pending', attempts: 1, run_id: 'r1' })
    expect(new Date(db.events[0].next_attempt_at).getTime()).toBe(NOW.getTime() + 15_000)

    // Too early: the retry is not due and the run is still busy.
    expect(await drainInbox(NOW)).toMatchObject({ delivered: 0 })
    vi.setSystemTime(new Date(NOW.getTime() + 2 * 60_000))
    expect(await drainInbox(new Date())).toMatchObject({ delivered: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'hello' })
    expect(db.events[0]).toMatchObject({ status: 'delivered', run_id: 'r1' })
  })

  it('a reply between the send and the park is kept and resumes the wait that parks after it', async () => {
    addWorkflow(replyGraph())
    addRun()
    // The run is mid-advance (running), not yet waiting: nothing to deliver to.
    expect(await emitWorkflowEvent(reply('early'))).toEqual({ resumed: 0 })
    expect(db.events[0]).toMatchObject({ status: 'unmatched' })
    await start()
    expect(db.runs.r1.status).toBe('waiting')

    // A wait parked after the event does not take it; one parked by an advance that began before it does.
    db.runs.r1.wait.since = new Date(NOW.getTime() + 1_000).toISOString()
    expect(await drainInbox(new Date())).toMatchObject({ delivered: 0 })
    expect(db.runs.r1.status).toBe('waiting')
    db.runs.r1.wait.since = new Date(NOW.getTime() - 1_000).toISOString()
    expect(await drainInbox(new Date())).toMatchObject({ delivered: 1 })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'early' })
    expect(db.events[0].status).toBe('delivered')
  })

  it('an unmatched event expires after 15 minutes', async () => {
    expect(await emitWorkflowEvent(reply('nobody'))).toEqual({ resumed: 0 })
    vi.setSystemTime(new Date(NOW.getTime() + 16 * 60_000))
    expect(await drainInbox(new Date())).toMatchObject({ expired: 1 })
    expect(db.events[0].status).toBe('expired')
  })

  it('the same provider id twice resumes once', async () => {
    addWorkflow(replyGraph())
    addRun('r1')
    await start('r1')
    expect(await emitWorkflowEvent(reply('hi', 'wa:m1'))).toEqual({ resumed: 1 })
    // The next wait of the same kind must not take the redelivery.
    addRun('r2')
    await start('r2')
    expect(await emitWorkflowEvent(reply('hi', 'wa:m1'))).toEqual({ resumed: 0 })
    expect(db.runs.r2.status).toBe('waiting')
    expect(db.events).toHaveLength(1)
  })

})

describe('retryable', () => {
  it('does not retry a dial refusal that will not change, nor a node blocked too long', () => {
    for (const e of ['dnd', 'suppressed', 'opted_out', 'program_disabled', 'call_limit', 'not_test_number', 'no_recipient', "no_recipient: set the node's To", 'blocked_too_long:phone_busy']) expect(retryable(e), e).toBe(false)
  })

  it('still retries what may pass: a timeout, a provider error', () => {
    for (const e of ['node_timeout', 'dial_failed', 'voice service down', 'agent_not_found']) expect(retryable(e), e).toBe(true)
  })
})
