// @vitest-environment node
//
// DB-backed (jeffi_test): parallel branches (WP2.1) on the real engine. "Do at once, continue on whichever reply comes
// first", a branch event resuming one branch, an unstructured edge refused at publish, and a run parked before the change
// (no branch rows, no `_branched` marker) resuming as it always did. Mirrors workflow-nodes-e2e's harness; nothing is sent.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../packages/store-core/integration-tests/db/harness'

const PROGRAM = 'showcase-offer'
const position = { x: 0, y: 0 }
const nodeOf = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position })
const edgeOf = (from: string, fromPort: string, to: string) => ({ id: `${from}.${fromPort}.${to}`, from, fromPort, to })

// t -> Do at once (a: wait for a reply, b: wait for a call to end) -> Merge(first) -> End
const forkGraph = (mode: 'first' | 'all') => ({
  nodes: [
    nodeOf('t', 'trigger.manual'),
    nodeOf('p', 'flow.parallel', { branches: ['a', 'b'] }),
    nodeOf('wr', 'wait.reply', { timeoutMinutes: 60 }),
    nodeOf('we', 'wait.event', { event: 'call.ended', timeoutMinutes: 60 }),
    nodeOf('m', 'flow.merge', { mode }),
    nodeOf('e', 'end', { outcome: 'joined' }),
  ],
  edges: [edgeOf('t', 'out', 'p'), edgeOf('p', 'a', 'wr'), edgeOf('p', 'b', 'we'), edgeOf('wr', 'reply', 'm'), edgeOf('wr', 'timeout', 'm'), edgeOf('we', 'event', 'm'), edgeOf('we', 'timeout', 'm'), edgeOf('m', 'out', 'e')],
})

describe.skipIf(!API_DB_ENABLED)('parallel branches (real DB, real engine)', () => {
  let pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }
  let store: typeof import('@controller/lib/outreach/workflows/store')
  let runsMod: typeof import('@controller/lib/outreach/workflows/runs')
  let engine: typeof import('@controller/lib/outreach/workflows/engine')
  let recipient: typeof import('@controller/lib/outreach/workflows/recipient')
  const suffix = crypto.randomBytes(3).toString('hex')
  const base = 9_700_000_000 + (parseInt(suffix, 16) % 1_000_000) * 100
  let phoneIdx = 0
  const actor = { id: null as string | null, label: `wf-branches-${suffix}` }
  const made = { workflows: [] as string[], phones: [] as string[] }
  let programBefore: { enabled: boolean; daily_cap: number; concurrency: number; test_numbers: string[] } | null = null
  const q = (sql: string, params?: unknown[]) => pool.query(sql, params)

  async function publish(name: string, graph: unknown) {
    const wf = await store.createWorkflow({ name: `wfbr ${name} ${suffix}` }, actor)
    made.workflows.push(wf.id)
    await store.updateDraft(wf.id, { graph }, actor)
    await store.publishWorkflow(wf.id, actor)
    return wf
  }
  async function contact() {
    const phone = `+91${base + ++phoneIdx}`
    made.phones.push(phone)
    const c = await recipient.upsertRecipient(phone, { display: { business_name: `BR ${phone.slice(-4)}` }, overwrite: true })
    await q(`UPDATE outreach_program_state SET test_numbers = array_append(test_numbers, $2) WHERE program = $1`, [PROGRAM, phone])
    return c
  }
  const start = async (wfId: string, contactId: string) => {
    const r = await runsMod.startRun({ workflowId: wfId, subject: { type: 'contact', id: contactId }, source: 'test' })
    if (!('run' in r)) throw new Error(`run not started: ${r.skipped}`)
    return r.run.id
  }
  const runOf = async (id: string) => (await q(`SELECT * FROM workflow_runs WHERE id = $1`, [id])).rows[0]
  const branchesOf = async (id: string) => (await q(`SELECT exit, status, node_id FROM workflow_run_branches WHERE run_id = $1 ORDER BY exit`, [id])).rows
  const stepsOf = async (id: string) => (await q(`SELECT node_id, status, port, branch_id FROM workflow_steps WHERE run_id = $1 ORDER BY id`, [id])).rows

  beforeAll(async () => {
    const url = requireTestDb()
    process.env.CONTROL_PLANE_DATABASE_URL = url
    process.env.OUTREACH_TEST_MODE = '1'
    pool = (await import('@controller/lib/outreach/db')).outreachPool()
    store = await import('@controller/lib/outreach/workflows/store')
    runsMod = await import('@controller/lib/outreach/workflows/runs')
    engine = await import('@controller/lib/outreach/workflows/engine')
    recipient = await import('@controller/lib/outreach/workflows/recipient')
    const ps = await (await import('@controller/lib/outreach/program-state')).getProgramState(PROGRAM)
    programBefore = { enabled: ps.enabled, daily_cap: ps.daily_cap, concurrency: ps.concurrency, test_numbers: ps.test_numbers ?? [] }
    await q(`UPDATE outreach_program_state SET enabled = true, daily_cap = 100000, concurrency = 100000 WHERE program = $1`, [PROGRAM])
  }, 60_000)

  afterAll(async () => {
    if (!pool) return
    const quiet = (p: Promise<unknown>) => p.catch(() => {})
    const wf = made.workflows
    await quiet(q(`DELETE FROM workflow_steps WHERE run_id IN (SELECT id FROM workflow_runs WHERE workflow_id = ANY($1::uuid[]))`, [wf]))
    await quiet(q(`DELETE FROM workflow_events WHERE subject_id IN (SELECT id::text FROM outreach_contacts WHERE phone = ANY($1::text[]))`, [made.phones]))
    await quiet(q(`DELETE FROM workflow_runs WHERE workflow_id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`UPDATE workflows SET current_version_id = NULL WHERE id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM workflow_versions WHERE workflow_id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM workflows WHERE id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM outreach_contacts WHERE phone = ANY($1::text[])`, [made.phones]))
    if (programBefore) await quiet(q(`UPDATE outreach_program_state SET enabled = $2, daily_cap = $3, concurrency = $4, test_numbers = $5::text[] WHERE program = $1`, [PROGRAM, programBefore.enabled, programBefore.daily_cap, programBefore.concurrency, programBefore.test_numbers]))
  }, 60_000)

  it('continues on whichever reply comes first and cancels the other branch', async () => {
    const wf = await publish('first', forkGraph('first'))
    const c = await contact()
    const runId = await start(wf.id, c.id)
    let run = await runOf(runId)
    expect(run.status).toBe('waiting')
    expect(await branchesOf(runId)).toEqual([
      { exit: 'a', status: 'waiting', node_id: 'wr' },
      { exit: 'b', status: 'waiting', node_id: 'we' },
    ])
    expect((await engine.emitWorkflowEvent({ kind: 'whatsapp.reply', subjectType: 'contact', subjectId: c.id, data: { text: 'yes' } })).resumed).toBe(1)
    run = await runOf(runId)
    expect(run).toMatchObject({ status: 'completed', outcome: 'joined' })
    expect((await branchesOf(runId)).map(b => `${b.exit}:${b.status}`)).toEqual(['a:done', 'b:cancelled'])
    const steps = await stepsOf(runId)
    expect(steps.find(s => s.node_id === 'wr' && s.status === 'ok')?.branch_id).toBeTruthy()
    expect(steps.find(s => s.node_id === 'm')).toMatchObject({ status: 'ok', port: 'out' })
    // The cancelled branch's wait is closed: a late call event reaches nobody.
    expect((await engine.emitWorkflowEvent({ kind: 'call.ended', subjectType: 'contact', subjectId: c.id, data: {} })).resumed).toBe(0)
  }, 60_000)

  it('waits for all branches: an event resumes one branch, the merge holds until the other arrives', async () => {
    const wf = await publish('all', forkGraph('all'))
    const c = await contact()
    const runId = await start(wf.id, c.id)
    await engine.emitWorkflowEvent({ kind: 'whatsapp.reply', subjectType: 'contact', subjectId: c.id, data: { text: 'hi' } })
    let run = await runOf(runId)
    expect(run.status).toBe('waiting')
    expect((await branchesOf(runId)).map(b => `${b.exit}:${b.status}`)).toEqual(['a:arrived', 'b:waiting'])
    await engine.emitWorkflowEvent({ kind: 'call.ended', subjectType: 'contact', subjectId: c.id, data: {} })
    run = await runOf(runId)
    expect(run).toMatchObject({ status: 'completed', outcome: 'joined' })
    expect(run.context.nodes.m.branches.a).toMatchObject({ text: 'hi' })
  }, 60_000)

  it('an edge that crosses between branches is refused at publish', async () => {
    const g = forkGraph('all')
    g.edges.push(edgeOf('wr', 'reply', 'we'))
    g.edges = g.edges.filter(e => !(e.from === 'wr' && e.fromPort === 'reply' && e.to === 'm'))
    const wf = await store.createWorkflow({ name: `wfbr bad ${suffix}` }, actor)
    made.workflows.push(wf.id)
    await store.updateDraft(wf.id, { graph: g }, actor)
    await expect(store.publishWorkflow(wf.id, actor)).rejects.toMatchObject({ status: 422 })
  }, 60_000)

  it('a run parked before the change (no branch rows) still resumes through its event', async () => {
    const wf = await publish('legacy', {
      nodes: [nodeOf('t', 'trigger.manual'), nodeOf('wr', 'wait.reply', { timeoutMinutes: 60 }), nodeOf('e', 'end', { outcome: 'legacy-ok' })],
      edges: [edgeOf('t', 'out', 'wr'), edgeOf('wr', 'reply', 'e')],
    })
    const c = await contact()
    const runId = await start(wf.id, c.id)
    expect((await runOf(runId)).status).toBe('waiting')
    expect(await branchesOf(runId)).toEqual([])
    expect((await runOf(runId)).context._branched).toBeUndefined()
    expect((await engine.emitWorkflowEvent({ kind: 'whatsapp.reply', subjectType: 'contact', subjectId: c.id, data: { text: 'x' } })).resumed).toBe(1)
    expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'legacy-ok' })
  }, 60_000)
})
