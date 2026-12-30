// @vitest-environment node
//
// DB-backed (jeffi_test): every workflow node type, one tiny published workflow each (trigger -> node -> an End per exit),
// started through a real test execution (createExecution, mode 'test', one typed row of the trigger's declared inputs) and driven by the real engine
// (advanceRun inside the execution, runDueWorkflows and emitWorkflowEvent for waits). Asserted: the run's status and
// outcome, one step row per node with its exit, and the node's side effects in the DB.
// Only boundaries are mocked: the AI gateway, the voice client, the mail sender and the https request behind http.request.
// WhatsApp stays in capture mode (OUTREACH_TEST_MODE), so nothing is sent. The cases come from NODE_MANIFEST through the
// shared fixture table (tests/lib/outreach/workflows/node-fixtures.ts): a node with no fixture fails here by name.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { IDS, NODE_FIXTURES, ev, type NodeFixture } from '../../tests/lib/outreach/workflows/node-fixtures'
import { NODE_MANIFEST, nodePorts } from '@controller/lib/outreach/workflows/node-manifest'
import { resolvePath } from '@controller/lib/outreach/workflows/template'

const h = vi.hoisted(() => ({
  ai: 'ok',
  placeCall: vi.fn(),
  hangupCall: vi.fn(),
  sendMail: vi.fn(),
  httpRequests: 0,
}))

vi.mock('@controller/lib/outreach/voice-client', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/voice-client')>()), placeCall: h.placeCall, hangupCall: h.hangupCall }))
vi.mock('@/lib/shared/ai-client', async orig => ({ ...(await orig<typeof import('@/lib/shared/ai-client')>()), aiChat: async () => ({ content: h.ai }) }))
vi.mock('@/lib/shared/mail-audit', async orig => ({ ...(await orig<typeof import('@/lib/shared/mail-audit')>()), sendAuditedMail: (...a: unknown[]) => h.sendMail(...a) }))
vi.mock('node:dns/promises', async orig => ({ ...(await orig<typeof import('node:dns/promises')>()), lookup: async () => [{ address: '93.184.216.34', family: 4 }] }))
vi.mock('node:https', async orig => {
  const actual = await orig<typeof import('node:https')>()
  const { EventEmitter } = await import('node:events')
  const request = (_opts: unknown, cb: (res: any) => void) => {
    h.httpRequests++
    const req: any = new EventEmitter()
    req.write = () => {}
    req.destroy = () => {}
    req.end = () =>
      queueMicrotask(() => {
        const res: any = new EventEmitter()
        res.statusCode = 200
        res.destroy = () => {}
        cb(res)
        res.emit('data', Buffer.from('{"received":true}'))
        res.emit('close')
      })
    return req
  }
  return { ...actual, request, default: { ...(actual as any).default, request } }
})

const PROGRAM = 'showcase-offer'
// Sub-nodes (agent, tools) are never steps of a run; the call and agent e2e tests run them under a call. A retired type
// runs only on a version published before it was retired: publishing upgrades it. Items-engine nodes (core.*) do not run in
// the one-node graphs; their executors are tested in tests/lib/outreach/workflows/items.
const TYPES = Object.keys(NODE_MANIFEST).filter(t => !NODE_MANIFEST[t].subNode && !NODE_MANIFEST[t].deprecated && !NODE_MANIFEST[t].items)
const TEXT = (text: string) => ({ operation: 'send_message', messageType: 'text', text })
/** The trigger's declared schema: the phone the run is about, and the plain fields the fixtures read (other row keys are kept as given). */
const INPUTS = [
  { name: 'phone', label: 'Phone', type: 'phone', required: true },
  { name: 'business_name', type: 'text' },
  { name: 'source', type: 'text' },
  { name: 'name', type: 'text' },
  { name: 'order', type: 'text' },
]

describe.skipIf(!API_DB_ENABLED)('workflow nodes end to end (real DB, real engine, mocked boundaries)', () => {
  let pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }
  let store: typeof import('@controller/lib/outreach/workflows/store')
  let executions: typeof import('@controller/lib/outreach/workflows/executions')
  let runsMod: typeof import('@controller/lib/outreach/workflows/runs')
  let engine: typeof import('@controller/lib/outreach/workflows/engine')
  let recipient: typeof import('@controller/lib/outreach/workflows/recipient')
  let agentRuns: typeof import('@controller/lib/outreach/agent/runs')

  const suffix = crypto.randomBytes(3).toString('hex')
  const base = 9_800_000_000 + (parseInt(suffix, 16) % 1_000_000) * 100
  let phoneIdx = 0
  const actor = { id: null as string | null, label: `wf-nodes-e2e-${suffix}` }
  const made = { workflows: [] as string[], phones: [] as string[], skills: [] as string[] }
  const agents = { a: '', b: '' }
  let programBefore: { enabled: boolean; daily_cap: number; concurrency: number; test_numbers: string[] } | null = null

  const q = (sql: string, params?: unknown[]) => pool.query(sql, params)
  const nextPhone = () => {
    const p = `+91${base + ++phoneIdx}`
    made.phones.push(p)
    return p
  }
  const subst = <T>(v: T): T => JSON.parse(JSON.stringify(v).split(IDS.agent2).join(agents.b).split(IDS.agent).join(agents.a))
  const position = { x: 0, y: 0 }
  const endNode = (id: string, outcome: string) => ({ id, type: 'end', config: { outcome }, position })
  const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position })
  const edge = (from: string, fromPort: string, to: string) => ({ id: `${from}.${fromPort}`, from, fromPort, to })

  /** trigger -> node -> an End per exit named `port:<exit>`; with `park`, the node follows a WhatsApp Wait for reply. */
  function graphOf(type: string, config: Record<string, unknown>, park = false) {
    const spec = NODE_MANIFEST[type]
    const n = { id: 'n', type, config, position }
    if (spec.trigger) return { nodes: [n, endNode('e_out', 'port:out')], edges: [{ id: 'x', from: 'n', fromPort: 'out', to: 'e_out' }] }
    const ports = nodePorts(n)
    const front = park ? [{ id: 'w', type: 'whatsapp', config: { operation: 'wait_reply', timeoutMinutes: 60 }, position }] : []
    return {
      nodes: [{ id: 't', type: 'trigger.manual', config: { subject: 'phone', inputs: INPUTS }, position }, ...front, n, ...ports.map(p => endNode(`e_${p}`, `port:${p}`))],
      edges: [
        ...(park ? [{ id: 'x0', from: 't', fromPort: 'out', to: 'w' }, { id: 'x1', from: 'w', fromPort: 'out', to: 'n' }] : [{ id: 'x0', from: 't', fromPort: 'out', to: 'n' }]),
        ...ports.map(p => ({ id: `x_${p}`, from: 'n', fromPort: p, to: `e_${p}` })),
      ],
    }
  }

  async function publish(name: string, graph: unknown) {
    const wf = await store.createWorkflow({ name: `wfe2e ${name} ${suffix}` }, actor)
    made.workflows.push(wf.id)
    await store.updateDraft(wf.id, { graph }, actor)
    await store.publishWorkflow(wf.id, actor)
    return wf
  }

  /** The number's ledger row, with WhatsApp consent and the 24-hour window open (what a reply would have done); a program test number. */
  async function leadContact(phone: string, consent = true, window = true) {
    const c = await recipient.upsertRecipient(phone, { display: { business_name: `E2E ${phone.slice(-4)}` }, overwrite: true })
    await q(`UPDATE outreach_contacts SET consent_whatsapp_at = CASE WHEN $2 THEN now() END, wa_window_expires_at = CASE WHEN $3 THEN now() + interval '20 hours' END WHERE id = $1`, [c.id, consent, window])
    await q(`UPDATE outreach_program_state SET test_numbers = array_append(test_numbers, $2) WHERE program = $1`, [PROGRAM, phone])
    return c
  }

  async function startTest(wfId: string, phone: string, row: Record<string, unknown> = {}) {
    // Non-dry: the number is a program test number (leadContact), so the real gates run.
    const exec = await executions.createExecution({ workflowId: wfId, mode: 'test', source: { kind: 'rows', rows: [{ phone, business_name: `E2E ${phone.slice(-4)}`, source: 'e2e', ...row }] } }, actor)
    const runs = (await q(`SELECT id FROM workflow_runs WHERE execution_id = $1`, [exec.id])).rows
    expect(runs, 'a test execution of one row makes exactly one run').toHaveLength(1)
    return { exec, runId: runs[0].id as string }
  }

  /** A production run for a number that is not a test number, so limits such as flow.dedupe apply. */
  async function startProduction(wfId: string, phone: string, row: Record<string, unknown> = {}) {
    await recipient.upsertRecipient(phone, { display: { business_name: `E2E ${phone.slice(-4)}` }, overwrite: true })
    const exec = await executions.createExecution({ workflowId: wfId, mode: 'production', source: { kind: 'rows', rows: [{ phone, business_name: `E2E ${phone.slice(-4)}`, source: 'e2e', ...row }] } }, actor)
    // First in the tick even when other executions are due; the worker then advances the run.
    await q(`UPDATE workflow_executions SET scheduled_at = '2000-01-01' WHERE id = $1`, [exec.id])
    await executions.startDueExecutions(new Date())
    const runs = (await q(`SELECT id FROM workflow_runs WHERE execution_id = $1`, [exec.id])).rows
    expect(runs, 'a production execution of one row makes exactly one run').toHaveLength(1)
    await dueNow(runs[0].id)
    return { exec, runId: runs[0].id as string }
  }

  const runOf = async (id: string) => (await q(`SELECT * FROM workflow_runs WHERE id = $1`, [id])).rows[0]
  const stepsOf = async (id: string) => (await q(`SELECT node_id, node_type, status, port, output FROM workflow_steps WHERE run_id = $1 ORDER BY id`, [id])).rows
  const dueNow = async (runId: string) => {
    await q(`UPDATE workflow_runs SET wake_at = now() - interval '1 minute', lease_until = NULL WHERE id = $1`, [runId])
    await engine.runDueWorkflows(new Date())
  }
  // What a send leaves behind: the run reached its contact.
  const messaged = (runId: string) =>
    q(`INSERT INTO outreach_messages (contact_id, direction, body, status, workflow_run_id) SELECT subject_id::uuid, 'out', 'e2e', 'sent', id FROM workflow_runs WHERE id = $1`, [runId])
  const outMessages = async (contactId: string) => (await q(`SELECT body, status FROM outreach_messages WHERE contact_id = $1 AND direction = 'out' ORDER BY created_at`, [contactId])).rows
  const fill = (v: unknown, out: unknown, runId: string): unknown =>
    v === '$run' ? runId : typeof v === 'string' && v.startsWith('$node.') ? resolvePath(out, v.slice(6)) : Array.isArray(v) ? v.map(x => fill(x, out, runId)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, out, runId)])) : v

  beforeAll(async () => {
    const url = requireTestDb()
    const cpUrl = process.env.CONTROL_PLANE_DATABASE_URL
    if (cpUrl && new URL(cpUrl).pathname.replace(/^\//, '') !== 'jeffi_test') throw new Error('CONTROL_PLANE_DATABASE_URL must be jeffi_test for this test')
    process.env.CONTROL_PLANE_DATABASE_URL = url
    process.env.OUTREACH_TEST_MODE = '1'
    process.env.VOICE_SERVICE_URL = 'http://voice.invalid:8080'
    delete process.env.MAIL_DISABLED
    h.placeCall.mockImplementation(async (i: { callId: string }) => ({ providerCallId: `p-${i.callId.slice(0, 8)}`, duplicate: false }))
    h.sendMail.mockResolvedValue({ messageId: 'mail-e2e' })

    pool = (await import('@controller/lib/outreach/db')).outreachPool()
    store = await import('@controller/lib/outreach/workflows/store')
    executions = await import('@controller/lib/outreach/workflows/executions')
    runsMod = await import('@controller/lib/outreach/workflows/runs')
    engine = await import('@controller/lib/outreach/workflows/engine')
    recipient = await import('@controller/lib/outreach/workflows/recipient')
    agentRuns = await import('@controller/lib/outreach/agent/runs')
    const skills = await import('@controller/lib/outreach/agent/skill/store')
    const builtin = await import('@controller/lib/outreach/agent/skill/builtin')

    const ps = await (await import('@controller/lib/outreach/program-state')).getProgramState(PROGRAM)
    programBefore = { enabled: ps.enabled, daily_cap: ps.daily_cap, concurrency: ps.concurrency, test_numbers: ps.test_numbers ?? [] }
    await q(`UPDATE outreach_program_state SET enabled = true, daily_cap = 100000, concurrency = 100000 WHERE program = $1`, [PROGRAM])

    // Two lead agents the agent nodes can use: the default Showcase skill under test names (call.place passes the phone itself).
    const src = builtin.BUILTIN_SKILLS.find(b => b.slug === 'showcase-offer')!
    for (const [key, tag] of [['a', 'a'], ['b', 'b']] as const) {
      const content = src.content.replace('name: showcase-offer', `name: wfe2e-${tag}-${suffix}`)
      expect(content).not.toBe(src.content)
      const created = await skills.createSkill({ tenantId: null, program: PROGRAM, content, actor })
      made.skills.push(created.skill.id)
      agents[key] = created.skill.id
    }
  }, 60_000)

  afterAll(async () => {
    if (!pool) return
    const wf = made.workflows
    const quiet = (p: Promise<unknown>) => p.catch(() => {})
    await quiet(q(`DELETE FROM admin_notifications WHERE entity_type = 'workflow_run' AND split_part(entity_id, ':', 1) IN (SELECT id::text FROM workflow_runs WHERE workflow_id = ANY($1::uuid[]))`, [wf]))
    await quiet(q(`DELETE FROM workflow_steps WHERE run_id IN (SELECT id FROM workflow_runs WHERE workflow_id = ANY($1::uuid[]))`, [wf]))
    await quiet(q(`DELETE FROM workflow_runs WHERE workflow_id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM workflow_executions WHERE workflow_id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`UPDATE workflows SET current_version_id = NULL WHERE id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM workflow_versions WHERE workflow_id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM workflows WHERE id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM admin_notifications WHERE link IN (SELECT '/workflows/contacts/' || id FROM outreach_contacts WHERE phone = ANY($1::text[]))`, [made.phones]))
    // The contact cascades its jobs, runs, calls, messages and events; the skill its versions.
    await quiet(q(`DELETE FROM outreach_contacts WHERE phone = ANY($1::text[])`, [made.phones]))
    await quiet(q(`DELETE FROM outreach_skills WHERE id = ANY($1::uuid[])`, [made.skills]))
    await quiet(q(`DELETE FROM outreach_events WHERE actor = $1`, [actor.label]))
    if (programBefore) await quiet(q(`UPDATE outreach_program_state SET enabled = $2, daily_cap = $3, concurrency = $4, test_numbers = $5::text[] WHERE program = $1`, [PROGRAM, programBefore.enabled, programBefore.daily_cap, programBefore.concurrency, programBefore.test_numbers]))
  }, 60_000)

  it('has a fixture for every node type in the manifest', () => {
    const missing = TYPES.filter(t => !NODE_FIXTURES[t])
    expect(missing, `node types without a fixture in tests/lib/outreach/workflows/node-fixtures.ts: ${missing.join(', ')}`).toEqual([])
  })

  describe.each(TYPES)('%s', type => {
    const f: NodeFixture | undefined = NODE_FIXTURES[type]
    it.skipIf(!f || f.e2e.skip !== undefined)('runs through the real engine: status, outcome, step log and side effects', async () => {
      const e2e = f.e2e
      const config = subst(f.config)
      const phone = nextPhone()
      const contactId = (await leadContact(phone, e2e.contact?.consent ?? true, e2e.contact?.window ?? true)).id
      h.ai = subst(e2e.ai ?? f.env?.ai ?? 'ok')
      const wf = await publish(type, graphOf(type, config))
      const { runId } = await startTest(wf.id, phone, e2e.row)
      if (!NODE_MANIFEST[type].trigger) expect((await runOf(runId)).subject_id, `${type}: the run is about the typed phone's ledger row`).toBe(contactId)

      let run = await runOf(runId)
      expect(e2e.status, `${type}: run status ${run.status} (error ${run.error})`).toContain(run.status)
      if (run.status === 'completed') expect(subst(e2e.outcomes), `${type}: outcome ${run.outcome}`).toContain(run.outcome)
      if (run.status === 'failed') expect(run.error, `${type}: a failed run says why`).toBeTruthy()

      const steps = await stepsOf(runId)
      const done = steps.filter(s => s.status !== 'waiting')
      expect(new Set(done.map(s => s.node_id)).size, `${type}: one step row per node, got ${JSON.stringify(steps.map(s => `${s.node_id}:${s.status}`))}`).toBe(done.length)
      expect(steps.find(s => s.node_id === 'n'), `${type}: the node has a step row`).toMatchObject({ node_type: type })
      if (!NODE_MANIFEST[type].trigger) expect(steps[0]).toMatchObject({ node_id: 't', node_type: 'trigger.manual', status: 'ok', port: 'out' })
      if (run.status === 'completed' && String(run.outcome).startsWith('port:')) {
        const last = steps[steps.length - 1]
        expect(last, `${type}: the exit taken ends in its End node`).toMatchObject({ node_id: `e_${String(run.outcome).slice(5)}`, node_type: 'end' })
        expect(steps.find(s => s.node_id === 'n')!.port).toBe(String(run.outcome).slice(5))
      }

      const check = () => e2e.check?.({ q, contactId, runId, workflowId: wf.id, phone })
      await check()

      if (e2e.after) {
        const waiting = await runOf(runId)
        expect(waiting.status, `${type} should be waiting before its event`).toBe('waiting')
        if (e2e.after.event === 'timeout') await dueNow(runId)
        else {
          const out = waiting.context.nodes.n
          const event = { ...e2e.after.event, subjectId: contactId, data: fill(subst(e2e.after.event.data), out, runId) as Record<string, unknown> }
          expect((await engine.emitWorkflowEvent(event)).resumed, `${type}: the event reached the waiting run`).toBe(1)
        }
        run = await runOf(runId)
        expect(e2e.after.status, `${type}: after the event the run is ${run.status} (${run.error})`).toContain(run.status)
        if (run.status === 'completed') expect(subst(e2e.after.outcomes), `${type}: outcome after the event ${run.outcome}`).toContain(run.outcome)
        const after = await stepsOf(runId)
        expect(after.filter(s => s.node_id === 'n' && s.status !== 'waiting').length, `${type}: the node is recorded once when it finishes`).toBeLessThanOrEqual(1)
        await check()
      }
    }, 60_000)
  })

  describe('channel nodes and the outreach guards, mid-run', () => {
    const CHANNEL = TYPES.filter(t => NODE_MANIFEST[t].channel && NODE_FIXTURES[t])
    it('the manifest still has channel nodes', () => expect(CHANNEL.length).toBeGreaterThan(0))

    it.each(CHANNEL)('%s: a contact who opts out while the run waits is reached by nothing', async type => {
      const f = NODE_FIXTURES[type]
      const phone = nextPhone()
      const c = await leadContact(phone)
      const dialled = h.placeCall.mock.calls.length
      const wf = await publish(`guard ${type}`, graphOf(type, subst(f.config), true))
      const { runId } = await startTest(wf.id, phone)
      expect((await runOf(runId)).status).toBe('waiting')
      await q(`UPDATE outreach_contacts SET opted_out_at = now(), status = 'opted_out' WHERE id = $1`, [c.id])
      expect((await engine.emitWorkflowEvent({ ...ev('whatsapp.reply', { text: 'hello' }), subjectId: c.id })).resumed).toBe(1)
      const run = await runOf(runId)
      expect(run).toMatchObject({ status: 'completed', outcome: 'opted_out' })
      expect(await outMessages(c.id)).toEqual([])
      expect((await q(`SELECT count(*)::int AS n FROM outreach_jobs WHERE contact_id = $1`, [c.id])).rows[0].n).toBe(0)
      expect((await q(`SELECT count(*)::int AS n FROM outreach_calls WHERE contact_id = $1`, [c.id])).rows[0].n).toBe(0)
      expect(h.placeCall.mock.calls.length).toBe(dialled)
      expect((await stepsOf(runId)).map(s => s.node_id)).toEqual(['t', 'w', 'w', 'n'])
    }, 60_000)

    it('a contact handed to a person while the run waits is not messaged either', async () => {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish('handoff guard', graphOf('whatsapp', TEXT('Hello'), true))
      const { runId } = await startTest(wf.id, phone)
      await q(`UPDATE outreach_contacts SET handoff_at = now() WHERE id = $1`, [c.id])
      await engine.emitWorkflowEvent({ ...ev('whatsapp.reply', { text: 'hi' }), subjectId: c.id })
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'handed_off' })
      expect(await outMessages(c.id)).toEqual([])
    }, 60_000)
  })

  describe('a send step replayed after a crash does not send twice', () => {
    it('whatsapp: the replay finds the message already out and takes the out exit', async () => {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish('replay text', graphOf('whatsapp', TEXT('Once only')))
      const { runId } = await startTest(wf.id, phone)
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'port:out' })
      const first = (await q(`SELECT created_at FROM outreach_messages WHERE contact_id = $1 AND direction = 'out'`, [c.id])).rows
      expect(first).toHaveLength(1)

      // The state the first attempt would have left: back on the send node, its marker written just before the message, no step saved.
      const ctx = (await runOf(runId)).context
      delete ctx.nodes.n
      ctx._sends = { 'n:1': { at: new Date(new Date(first[0].created_at).getTime() - 1000).toISOString() } }
      await q(
        `UPDATE workflow_runs SET status = 'running', current_node_id = 'n', steps = 1, context = $2, outcome = NULL, error = NULL, finished_at = NULL, wait = NULL, wake_at = NULL, lease_until = now() - interval '1 minute' WHERE id = $1`,
        [runId, JSON.stringify(ctx)]
      )
      await q(`DELETE FROM workflow_steps WHERE run_id = $1 AND node_id <> 't'`, [runId])
      await engine.runDueWorkflows(new Date())

      expect(await outMessages(c.id), 'the replay must not send a second message').toHaveLength(1)
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'port:out' })
      expect((await stepsOf(runId)).find(s => s.node_id === 'n')).toMatchObject({ status: 'ok', port: 'out', output: { replayed: true } })
    }, 60_000)

    it('the first attempt marks the run before it sends, and the marker is gone once the step is saved', async () => {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish('marker text', graphOf('whatsapp', TEXT('Marked')))
      const { runId } = await startTest(wf.id, phone)
      expect(await outMessages(c.id)).toHaveLength(1)
      expect((await runOf(runId)).context._sends ?? {}).toEqual({})
    }, 60_000)
  })

  describe('cancel and concurrency on a real run', () => {
    it('a run cancelled during its wait ignores the event, the cron and sends nothing', async () => {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish('cancel wait', graphOf('whatsapp', TEXT('Never sent'), true))
      const { runId } = await startTest(wf.id, phone)
      expect((await runOf(runId)).status).toBe('waiting')
      expect(await runsMod.cancelRun(runId, actor)).toMatchObject({ status: 'cancelled' })
      expect((await engine.emitWorkflowEvent({ ...ev('whatsapp.reply', { text: 'late' }), subjectId: c.id })).resumed).toBe(0)
      await dueNow(runId)
      expect(await runOf(runId)).toMatchObject({ status: 'cancelled', outcome: 'cancelled' })
      expect(await outMessages(c.id)).toEqual([])
      expect((await stepsOf(runId)).map(s => `${s.node_id}:${s.status}`)).toEqual(['t:ok', 'w:waiting'])
    }, 60_000)

    it('the same reply delivered twice at once moves the run once', async () => {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish('double reply', graphOf('wait.reply', { timeoutMinutes: 60 }))
      const { runId } = await startTest(wf.id, phone)
      const event = { ...ev('whatsapp.reply', { text: 'one' }), subjectId: c.id }
      const [a, b] = await Promise.all([engine.emitWorkflowEvent(event), engine.emitWorkflowEvent(event)])
      expect(a.resumed + b.resumed).toBe(1)
      const steps = await stepsOf(runId)
      expect(steps.filter(s => s.node_id === 'n' && s.status === 'ok')).toHaveLength(1)
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'port:reply' })
    }, 60_000)
  })

  describe('a run that waits for agents', () => {
    const DAY = 86_400_000
    const jobStatus = async (ids: string[]) => (await q(`SELECT status FROM outreach_jobs WHERE id = ANY($1::uuid[]) ORDER BY created_at, id`, [ids])).rows.map(r => r.status)

    /** A run parked on a hand-over whose agent has opened its conversation. */
    async function handedOver(name: string) {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish(name, graphOf('agent_handover', { operation: 'agent', skillId: agents.a }))
      const { runId } = await startTest(wf.id, phone)
      const jobId = (await runOf(runId)).context.nodes.n.jobId as string
      const conversation = await agentRuns.createRun({ contactId: c.id, skillVersionId: null, skillRef: 'e2e', jobId })
      return { c, runId, jobId, conversation }
    }

    /** The same, and that agent has promised a call five days from now. */
    async function promised(name: string) {
      const { c, runId, jobId, conversation } = await handedOver(name)
      const due = new Date(Date.now() + 5 * DAY)
      await agentRuns.scheduleTask({ runId: conversation.id, contactId: c.id, kind: 'call', dueAt: due, reason: 'callback', createdBy: 'voice' })
      return { c, runId, jobId, due }
    }

    /** The run has gone on longer than its workflow allows. */
    async function runsOutOfTime(runId: string) {
      await q(`UPDATE workflows SET settings = COALESCE(settings, '{}'::jsonb) || '{"runTimeoutMinutes": 60}'::jsonb WHERE id = (SELECT workflow_id FROM workflow_runs WHERE id = $1)`, [runId])
      await q(`UPDATE workflow_runs SET started_at = now() - interval '2 hours' WHERE id = $1`, [runId])
      await engine.failTimedOutRuns(new Date())
    }

    /** The step has given up. Cancelling its job tells the run as well, fire-and-forget, and either of the two may still be moving it. */
    const gaveUp = (runId: string) =>
      vi.waitFor(async () => expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'port:failed' }), { timeout: 15_000, interval: 100 })

    /** What the team was asked about them. */
    const asked = async (contactId: string) => (await q(`SELECT data->>'question' AS question FROM outreach_events WHERE contact_id = $1 AND kind = 'team_question'`, [contactId])).rows.map(r => r.question as string)

    it('its time is up before a booked call: it waits on until a day after that call, and still hears the agent', async () => {
      const { c, runId, jobId, due } = await promised('booked call')
      await dueNow(runId)
      const until = new Date(due.getTime() + DAY)
      expect(await runOf(runId)).toMatchObject({ status: 'waiting', wake_at: until, wait: { event: 'agent.finished', match: { jobId: [jobId] }, nodeId: 'n', timeoutAt: until.toISOString() } })
      expect(await jobStatus([jobId])).toEqual(['queued'])
      expect((await engine.emitWorkflowEvent({ ...ev('agent.finished', { jobId, status: 'completed', outcome: 'sold' }), subjectId: c.id })).resumed).toBe(1)
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'port:done' })
    }, 60_000)

    it('a booked call that never gets through holds the run once: then the step gives up, and the call goes with the job', async () => {
      const { c, runId, jobId } = await promised('stuck call')
      await dueNow(runId)
      expect((await runOf(runId)).status).toBe('waiting')
      await dueNow(runId)
      await gaveUp(runId)
      expect(await jobStatus([jobId])).toEqual(['cancelled'])
      expect((await q(`SELECT status FROM outreach_agent_tasks WHERE contact_id = $1`, [c.id])).rows).toEqual([{ status: 'cancelled' }])
      expect(await asked(c.id)).toEqual([expect.stringContaining('They want a call back: ')])
    }, 60_000)

    it.each(['cancelled', 'past its time limit'])('a run %s drops the call its agent has promised: the team is asked to ring, unless they opted out', async how => {
      const stop = (runId: string) => (how === 'cancelled' ? runsMod.cancelRun(runId, actor) : runsOutOfTime(runId))
      const { c, runId, jobId } = await promised(`promised ${how}`)
      await stop(runId)
      expect(await jobStatus([jobId])).toEqual(['cancelled'])
      expect(await asked(c.id)).toEqual([expect.stringContaining('They want a call back: ')])

      const left = await promised(`left alone ${how}`)
      await q(`UPDATE outreach_contacts SET opted_out_at = now() WHERE id = $1`, [left.c.id])
      await stop(left.runId)
      expect(await jobStatus([left.jobId])).toEqual(['cancelled'])
      expect(await asked(left.c.id)).toEqual([])
    }, 60_000)

    it("the time a step's call promised to ring back counts until it has passed, and never for somebody who opted out", async () => {
      const c = await leadContact(nextPhone())
      const at = new Date(Date.now() + DAY)
      const { id } = (await q(`INSERT INTO outreach_calls (contact_id, language, status, callback_at) VALUES ($1, 'en', 'in_progress', $2) RETURNING id`, [c.id, at])).rows[0]
      expect(await agentRuns.callbackOn(id, new Date())).toEqual(at)
      expect(await agentRuns.callbackOn(id, at)).toBeNull()
      await q(`UPDATE outreach_contacts SET opted_out_at = now() WHERE id = $1`, [c.id])
      expect(await agentRuns.callbackOn(id, new Date())).toBeNull()
    }, 60_000)

    it('its time is up while the agent is on the phone with them, a ring-back included: it waits an hour more, then gives up', async () => {
      const { c, runId, jobId } = await handedOver('on the phone')
      const { getJobById, isStepJob } = await import('@controller/lib/outreach/agent/jobs')
      const { dialJobCall } = await import('@controller/lib/outreach/agent/runtime')
      const { handleCallEvent } = await import('@controller/lib/outreach/call-events')
      const open = async () => (await q(`SELECT id FROM outreach_calls WHERE contact_id = $1 AND ended_at IS NULL`, [c.id])).rows.map(r => r.id as string)
      const job = (await getJobById(jobId))!
      await dialJobCall(c, job, new Date())
      const [first] = await open()
      await handleCallEvent(first, { type: 'answered' })
      await dueNow(runId)
      const run = await runOf(runId)
      expect(run).toMatchObject({ status: 'waiting', wait: { event: 'agent.finished', match: { jobId: [jobId] }, nodeId: 'n' } })
      expect(Math.round((run.wake_at.getTime() - Date.now()) / 60_000)).toBe(60)

      await handleCallEvent(first, { type: 'ended', data: { durationS: 20, redialLanguage: 'hi' } })
      const [second] = await open()
      expect(second).not.toBe(first)
      await dueNow(runId)
      expect((await runOf(runId)).status).toBe('waiting')
      await handleCallEvent(second, { type: 'ended', data: { durationS: 60 } })
      // No step of the workflow waits for this call, so its agent may ring again by itself.
      expect(await isStepJob(job, null)).toBe(false)
      await dueNow(runId)
      await gaveUp(runId)
      expect(await jobStatus([jobId])).toEqual(['cancelled'])
    }, 60_000)

    it('a run past its time limit waits for a call that is on, then closes the job of the call it waits for', async () => {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish('call past its time limit', graphOf('phone_call', { operation: 'place', to: '{{input.phone}}', skillId: agents.a }))
      const { runId } = await startTest(wf.id, phone)
      const jobId = (await runOf(runId)).context.nodes.n.jobId as string
      expect(await jobStatus([jobId])).toEqual(['active'])
      const { getJobById, isStepJob } = await import('@controller/lib/outreach/agent/jobs')
      expect(await isStepJob((await getJobById(jobId))!, null)).toBe(true)
      await runsOutOfTime(runId)
      expect((await runOf(runId)).status).toBe('waiting')
      expect(await jobStatus([jobId])).toEqual(['active'])
      // Over, and its end never reached the run.
      await q(`UPDATE outreach_calls SET ended_at = now() WHERE contact_id = $1`, [c.id])
      await runsOutOfTime(runId)
      expect(await runOf(runId)).toMatchObject({ status: 'failed', error: 'run_timeout' })
      expect(await jobStatus([jobId])).toEqual(['cancelled'])
    }, 60_000)

    it.each(['cancelled', 'past its time limit'])('a run %s stops every agent of a team', async how => {
      const phone = nextPhone()
      await leadContact(phone)
      const wf = await publish(`team ${how}`, graphOf('agent_handover', { operation: 'team', agents: [agents.a, agents.b] }))
      const { runId } = await startTest(wf.id, phone)
      const ids = (await runOf(runId)).wait.match.jobId as string[]
      expect(await jobStatus(ids)).toEqual(['queued', 'queued'])
      if (how === 'cancelled') await runsMod.cancelRun(runId, actor)
      else await runsOutOfTime(runId)
      expect((await runOf(runId)).status).toBe(how === 'cancelled' ? 'cancelled' : 'failed')
      expect(await jobStatus(ids)).toEqual(['cancelled', 'cancelled'])
    }, 60_000)

    it('a run cancelled while one of its parallel branches waits for an agent stops that agent', async () => {
      const phone = nextPhone()
      await leadContact(phone)
      const wf = await publish('branch cancel', {
        nodes: [
          node('t', 'trigger.manual', { subject: 'phone', inputs: INPUTS }),
          node('p', 'flow.parallel', { branches: ['a', 'b'] }),
          node('n', 'agent_handover', { operation: 'agent', skillId: agents.a }),
          node('w', 'whatsapp', { operation: 'wait_reply', timeoutMinutes: 60 }),
          node('m', 'flow.merge', { mode: 'all' }),
          endNode('e', 'joined'),
        ],
        edges: [edge('t', 'out', 'p'), edge('p', 'a', 'n'), edge('p', 'b', 'w'), edge('n', 'done', 'm'), edge('n', 'handed_off', 'm'), edge('w', 'out', 'm'), edge('m', 'out', 'e')],
      })
      const { runId } = await startTest(wf.id, phone)
      const jobId = (await runOf(runId)).context.nodes.n.jobId as string
      expect(await jobStatus([jobId])).toEqual(['queued'])
      await runsMod.cancelRun(runId, actor)
      expect(await jobStatus([jobId])).toEqual(['cancelled'])
    }, 60_000)
  })

  describe('a call in a parallel branch', () => {
    /** A run with a call in one branch and, in the other, the step `s` for every change they ask for on it. */
    async function beside(name: string, s: ReturnType<typeof node>) {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish(name, {
        nodes: [
          node('t', 'trigger.manual', { subject: 'phone', inputs: INPUTS }),
          node('p', 'flow.parallel', { branches: ['call', 'live'] }),
          node('n', 'phone_call', { operation: 'place', to: '{{input.phone}}', skillId: agents.a }),
          node('w', 'call_flow', { operation: 'wait_event', name: 'change_requested', timeoutMinutes: 60 }),
          s,
          node('m', 'flow.merge', { mode: 'all' }),
          endNode('e', 'joined'),
        ],
        edges: [edge('t', 'out', 'p'), edge('p', 'call', 'n'), edge('p', 'live', 'w'), edge('n', 'out', 'm'), edge('w', 'event', 's'), ...nodePorts(s).map(p => edge('s', p, 'w')), edge('w', 'ended', 'm'), edge('w', 'timeout', 'm'), edge('m', 'out', 'e')],
      })
      const { runId } = await startTest(wf.id, phone)
      const callOf = async () => (await runOf(runId)).context.nodes.n.callId as string
      const change = async () => engine.emitWorkflowEvent({ ...ev('call.event', { runId, callId: await callOf(), name: 'change_requested', data: {} }), subjectId: c.id })
      const callEnds = async () => engine.emitWorkflowEvent({ ...ev('call.ended', { runId, callId: await callOf(), answered: true, status: 'completed' }), subjectId: c.id })
      return { c, runId, callOf, change, callEnds }
    }

    it('a language change rings back as a new call: its branch follows that one, and the branch beside it goes on hearing what is said on it', async () => {
      const { runId, callOf, change } = await beside('branch ring-back', node('s', 'set', { values: { change: '1' } }))
      const { handleCallEvent } = await import('@controller/lib/outreach/call-events')
      const first = await callOf()
      await handleCallEvent(first, { type: 'answered' })
      await handleCallEvent(first, { type: 'ended', data: { durationS: 20, redialLanguage: 'hi' } })
      const second = await callOf()
      expect(second).not.toBe(first)
      expect((await change()).resumed).toBe(1)
      expect((await change()).resumed).toBe(1)
      await handleCallEvent(second, { type: 'answered' })
      await handleCallEvent(second, { type: 'ended', data: { durationS: 60 } })
      // call.ended reaches the engine fire-and-forget.
      await vi.waitFor(async () => expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'joined' }), { timeout: 15_000, interval: 100 })
      expect((await stepsOf(runId)).filter(s => s.node_id === 's')).toHaveLength(2)
    }, 60_000)

    it('the call ends while the branch beside it is busy: back at its wait it leaves by the end, once that end is told', async () => {
      const { c, runId, callOf, change, callEnds } = await beside('branch busy', node('s', 'wait.event', { event: 'webhook', timeoutMinutes: 60 }))
      const made = () => engine.emitWorkflowEvent({ ...ev('webhook', { x: 1 }), subjectId: c.id })
      // The run is also on the phone with somebody else, whose call says nothing about this one.
      const other = await leadContact(nextPhone())
      await q(`INSERT INTO outreach_calls (contact_id, language, status, workflow_run_id) VALUES ($1, 'en', 'in_progress', $2)`, [other.id, runId])
      expect((await change()).resumed).toBe(1)
      // Over, but it may still ring back.
      await q(`UPDATE outreach_calls SET ended_at = now() WHERE id = $1`, [await callOf()])
      expect((await made()).resumed).toBe(1)
      expect((await stepsOf(runId)).at(-1)).toMatchObject({ node_id: 'w', status: 'waiting' })
      expect((await change()).resumed).toBe(1)
      await callEnds()
      expect((await runOf(runId)).status).toBe('waiting')
      expect((await made()).resumed).toBe(1)
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'joined' })
      expect((await stepsOf(runId)).filter(s => s.node_id === 'w').at(-1)).toMatchObject({ status: 'ok', port: 'ended' })
    }, 60_000)

    it('they opt out during the call: the branch that would write to them ends there, and the run goes on after the call', async () => {
      const { c, runId, change, callEnds } = await beside('branch opted out', node('s', 'whatsapp', TEXT('Changed')))
      await q(`UPDATE outreach_contacts SET opted_out_at = now() WHERE id = $1`, [c.id])
      expect((await change()).resumed).toBe(1)
      expect(await outMessages(c.id)).toEqual([])
      expect((await runOf(runId)).status).toBe('waiting')
      await callEnds()
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'joined' })
    }, 60_000)
  })

  // What createWorkflow and the n8n import give: the items engine runs these, the app nodes through its adapter.
  describe('workflows built from blank', () => {
    /** The trigger, then the node 'n' and what follows it. */
    const blank = (nodes: unknown[], edges: unknown[] = []) => ({ engine: 'items', nodes: [node('t', 'trigger.manual', { subject: 'phone', inputs: INPUTS }), ...nodes], edges: [edge('t', 'out', 'n'), ...edges] })

    it.each(['yes', null])('a call goes on with the outcome its agent recorded (%s), and its job is closed', async outcome => {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish(`blank call ${outcome}`, blank(
        [
          node('n', 'phone_call', { operation: 'place', to: '={{ $json.phone }}' }),
          node('a', 'ai_agent', { skillId: agents.a }),
          node('o', 'structured_output', { fields: [{ name: 'outcome', type: 'string', description: 'How it went', values: ['yes', 'no'] }] }),
          node('i', 'core.if', { conditions: { combinator: 'and', conditions: [{ leftValue: '={{ $json.output.outcome }}', rightValue: 'yes', operator: { type: 'string', operation: 'equals' } }] } }),
          node('y', 'core.noOp'),
          node('x', 'core.noOp'),
        ],
        [{ ...edge('a', 'agent', 'n'), kind: 'agent' }, { ...edge('o', 'output', 'a'), kind: 'output' }, edge('n', 'out', 'i'), edge('i', 'true', 'y'), edge('i', 'false', 'x')]
      ))
      const { runId } = await startTest(wf.id, phone)
      const { callId, jobId } = (await runOf(runId)).context.nodes.n
      if (outcome) await (await import('@controller/lib/outreach/agent/jobs')).completeJob(jobId, outcome)
      expect((await engine.emitWorkflowEvent({ ...ev('call.ended', { callId, answered: true, status: 'completed' }), subjectId: c.id })).resumed).toBe(1)
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'done' })
      expect((await stepsOf(runId)).map(s => s.node_id)).toEqual(['t', 'n', 'n', 'i', outcome ? 'y' : 'x'])
      expect((await q(`SELECT status, outcome FROM outreach_jobs WHERE id = $1`, [jobId])).rows).toEqual([{ status: 'completed', outcome: outcome ?? 'call_ended' }])
    }, 60_000)

    it('a team of agents: the run waits for the second after the first has finished', async () => {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish('blank team', blank([node('n', 'agent_handover', { operation: 'team', agents: [agents.a, agents.b] })]))
      const { runId } = await startTest(wf.id, phone)
      const { wait } = await runOf(runId)
      const [first, second] = wait.match.jobId as string[]
      const finished = (jobId: string) => engine.emitWorkflowEvent({ ...ev('agent.finished', { jobId, status: 'completed', outcome: 'sold' }), subjectId: c.id })
      await finished(first)
      expect(await runOf(runId)).toMatchObject({ status: 'waiting', wait: { match: { jobId: [second] }, since: wait.since, timeoutAt: wait.timeoutAt } })
      await finished(second)
      expect(await runOf(runId)).toMatchObject({ status: 'completed', context: { nodes: { n: { results: [{ status: 'completed' }, { status: 'completed' }] } } } })
      expect((await stepsOf(runId)).at(-1)).toMatchObject({ node_id: 'n', status: 'ok', port: 'done' })
    }, 60_000)

    it('a task for the team can be marked done, and an approval by two needs both', async () => {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish('blank people', blank(
        [node('n', 'team', { operation: 'create_task', title: 'Check the menu', waitUntilDone: true, timeoutMinutes: 60 }), node('ok', 'team', { operation: 'send_for_approval', title: 'Refund', approvals: 2, timeoutMinutes: 60 })],
        [edge('n', 'out', 'ok')]
      ))
      const { runId } = await startTest(wf.id, phone)
      const decide = (nodeId: string, decision: string, by: string) => engine.emitWorkflowEvent({ ...ev('approval.decided', { runId, nodeId, decision, by }), subjectId: c.id })
      // `task` is how the run page knows to offer Done.
      expect((await runOf(runId)).context.nodes.n).toMatchObject({ task: true, status: 'pending' })
      await decide('n', 'done', 'admin:a')
      await decide('ok', 'approve', 'admin:a')
      expect(await runOf(runId)).toMatchObject({ status: 'waiting', current_node_id: 'ok' })
      await decide('ok', 'approve', 'admin:b')
      const run = await runOf(runId)
      expect(run.status).toBe('completed')
      expect(run.context.nodes.ok).toMatchObject({ decision: 'approved', approvals: [{ by: 'admin:a' }, { by: 'admin:b' }] })
    }, 60_000)

    it('a list in one run: who follows somebody it may not call gets a job of their own', async () => {
      const [first, second] = [nextPhone(), nextPhone()]
      await q(`UPDATE outreach_contacts SET dnd_status = 'dnd' WHERE id = $1`, [(await leadContact(first)).id])
      await leadContact(second)
      const wf = await publish('blank list', blank([node('n', 'phone_call', { operation: 'place', to: '={{ $json.phone }}', skillId: agents.a })]))
      const r = await runsMod.startRun({ workflowId: wf.id, subject: { type: 'none' }, source: 'test', isTest: true, triggerData: { items: [{ phone: first }, { phone: second }] } })
      const runId = 'run' in r ? r.run.id : ''
      expect((await runOf(runId)).status).toBe('waiting')
      const jobs = (await q(`SELECT c.phone, j.status FROM outreach_jobs j JOIN outreach_contacts c ON c.id = j.contact_id WHERE starts_with(j.source_ref, $1) ORDER BY j.created_at`, [`workflow:${runId}:`])).rows
      expect(jobs).toEqual([{ phone: first, status: 'cancelled' }, { phone: second, status: 'active' }])
    }, 60_000)
  })

  describe('flow.subworkflow', () => {
    it('starts the other workflow, waits for it, and takes completed when it finishes', async () => {
      const child = await publish('child', { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position }, { id: 's', type: 'set', config: { values: { x: '1' } }, position }, endNode('e', 'child-done')], edges: [{ id: 'a', from: 't', fromPort: 'out', to: 's' }, { id: 'b', from: 's', fromPort: 'out', to: 'e' }] })
      await store.setWorkflowStatus(child.id, 'active', actor)
      const phone = nextPhone()
      const c = await leadContact(phone)
      const wf = await publish('parent', graphOf('flow.subworkflow', { workflowId: child.id, wait: true, timeoutMinutes: 60 }))
      const { runId } = await startTest(wf.id, phone)
      expect(await runOf(runId)).toMatchObject({ status: 'waiting' })
      await engine.runDueWorkflows(new Date())
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'port:completed' })
      const childRun = (await q(`SELECT status, outcome, source_ref FROM workflow_runs WHERE workflow_id = $1 AND subject_id = $2`, [child.id, c.id])).rows
      expect(childRun).toHaveLength(1)
      expect(childRun[0]).toMatchObject({ status: 'completed', outcome: 'child-done' })
      expect(String(childRun[0].source_ref)).toMatch(/^sub:/)
    }, 60_000)

    it('takes failed for a workflow that is not active', async () => {
      const idle = await publish('idle child', { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position }, endNode('e', 'x')], edges: [{ id: 'a', from: 't', fromPort: 'out', to: 'e' }] })
      const phone = nextPhone()
      await leadContact(phone)
      const wf = await publish('parent of idle', graphOf('flow.subworkflow', { workflowId: idle.id }))
      const { runId } = await startTest(wf.id, phone)
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'port:failed' })
      expect((await stepsOf(runId)).find(s => s.node_id === 'n')).toMatchObject({ status: 'error', port: 'failed' })
    }, 60_000)
  })

  describe('flow.for_each_run', () => {
    it('starts one child per item, and a replay of the step starts nobody twice', async () => {
      const child = await publish('each child', { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position }, endNode('e', 'child-done')], edges: [{ id: 'a', from: 't', fromPort: 'out', to: 'e' }] })
      await store.setWorkflowStatus(child.id, 'active', actor)
      const phone = nextPhone()
      await leadContact(phone)
      const wf = await publish('each parent', graphOf('flow.for_each_run', { items: '["a","b","c"]', workflowId: child.id, wait: true, perMinute: 20, timeoutMinutes: 60 }))
      const { runId } = await startTest(wf.id, phone)
      expect(await runOf(runId)).toMatchObject({ status: 'waiting' })
      const kids = async () => (await q(`SELECT source_ref, parent_run_id FROM workflow_runs WHERE workflow_id = $1 ORDER BY source_ref`, [child.id])).rows
      expect((await kids()).map(r => r.source_ref)).toEqual([0, 1, 2].map(i => `each:${runId}:n:${i}`))
      expect((await kids()).every(r => r.parent_run_id === runId)).toBe(true)

      // The advance crashed before it saved: the run is back at the node, which runs again.
      await q(`UPDATE workflow_runs SET status = 'running', wait = NULL, wake_at = NULL, current_node_id = 'n', lease_until = NULL WHERE id = $1`, [runId])
      await engine.advanceRun(runId)
      expect(await kids()).toHaveLength(3)
    }, 60_000)

    it('goes on at once when it does not wait, with the counts of what it started', async () => {
      const child = await publish('each child 2', { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position }, endNode('e', 'child-done')], edges: [{ id: 'a', from: 't', fromPort: 'out', to: 'e' }] })
      await store.setWorkflowStatus(child.id, 'active', actor)
      const phone = nextPhone()
      await leadContact(phone)
      const wf = await publish('each parent 2', graphOf('flow.for_each_run', { items: '[{"id":1},{"id":2}]', workflowId: child.id, wait: false }))
      const { runId } = await startTest(wf.id, phone)
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'port:out' })
      expect((await stepsOf(runId)).find(s => s.node_id === 'n')!.output).toMatchObject({ total: 2, started: 2, skipped: 0 })
    }, 60_000)

    it('starts one batch per tick, re-parking on the node between batches (C10)', async () => {
      const child = await publish('each child 3', { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position }, endNode('e', 'child-done')], edges: [{ id: 'a', from: 't', fromPort: 'out', to: 'e' }] })
      await store.setWorkflowStatus(child.id, 'active', actor)
      const phone = nextPhone()
      await leadContact(phone)
      const wf = await publish('each parent 3', graphOf('flow.for_each_run', { items: '["a","b","c"]', workflowId: child.id, wait: false, perMinute: 1 }))
      const { runId } = await startTest(wf.id, phone)
      const kids = async () => (await q(`SELECT id FROM workflow_runs WHERE workflow_id = $1`, [child.id])).rows.length
      const tick = async () => {
        await q(`UPDATE workflow_runs SET context = jsonb_set(context, '{nodes,n,nextAt}', to_jsonb(now() - interval '1 minute')) WHERE id = $1`, [runId])
        await dueNow(runId)
      }
      expect(await runOf(runId)).toMatchObject({ status: 'waiting' })
      expect(await kids()).toBe(1)
      await tick()
      expect(await runOf(runId)).toMatchObject({ status: 'waiting', current_node_id: 'n' })
      expect(await kids()).toBe(2)
      expect((await runOf(runId)).context.nodes.n).toMatchObject({ total: 3, nextIndex: 2, started: 2 })
      await tick()
      expect(await kids()).toBe(3)
      expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'port:out' })
      expect((await stepsOf(runId)).filter(s => s.node_id === 'n' && s.status === 'waiting').length).toBeGreaterThanOrEqual(2)
    }, 60_000)
  })

  describe('flow.dedupe and event.emit', () => {
    it('flow.dedupe lets a contact through once: a run after one that reached them takes repeat', async () => {
      const phone = nextPhone()
      const wf = await publish('dedupe twice', graphOf('flow.dedupe', { window: 30, key: 'once' }))
      const first = await startProduction(wf.id, phone)
      expect(await runOf(first.runId)).toMatchObject({ status: 'completed', outcome: 'port:first' })
      // The first run ended without a call or a message: their turn is not used up.
      const reached = await startProduction(wf.id, phone)
      expect(await runOf(reached.runId)).toMatchObject({ status: 'completed', outcome: 'port:first' })
      await messaged(reached.runId)
      const second = await startProduction(wf.id, phone)
      expect(await runOf(second.runId)).toMatchObject({ status: 'completed', outcome: 'port:repeat' })
      expect((await stepsOf(second.runId)).find(s => s.node_id === 'n')!.output).toMatchObject({ first: false, key: 'once' })
    }, 60_000)

    it('a test number comes through first every time', async () => {
      const phone = nextPhone()
      await leadContact(phone)
      const wf = await publish('dedupe test number', graphOf('flow.dedupe', { window: 30, key: 'once' }))
      for (let i = 0; i < 2; i++) {
        const { runId } = await startTest(wf.id, phone)
        expect(await runOf(runId)).toMatchObject({ status: 'completed', outcome: 'port:first' })
        expect((await stepsOf(runId)).find(s => s.node_id === 'n')!.output).toMatchObject({ first: true, testNumber: true })
      }
    }, 60_000)

    it('a different key is a different turn', async () => {
      const phone = nextPhone()
      const wf = await publish('dedupe key', graphOf('flow.dedupe', { window: 30, key: '{{trigger.data.order}}' }))
      const a = await startProduction(wf.id, phone, { order: 'A1' })
      await messaged(a.runId)
      const b = await startProduction(wf.id, phone, { order: 'B2' })
      const c = await startProduction(wf.id, phone, { order: 'A1' })
      expect((await runOf(a.runId)).outcome).toBe('port:first')
      expect((await runOf(b.runId)).outcome).toBe('port:first')
      expect((await runOf(c.runId)).outcome).toBe('port:repeat')
    }, 60_000)

    it('event.emit continues another run of the same contact that waits on that name', async () => {
      const phone = nextPhone()
      const c = await leadContact(phone)
      const name = `e2e.named.${suffix}`
      const waiter = await publish('waits for a name', graphOf('wait.event', { event: 'custom', name, timeoutMinutes: 60 }))
      const emitter = await publish('emits a name', graphOf('event.emit', { name, data: { reason: 'resolved' } }))
      const w = await startTest(waiter.id, phone)
      expect((await runOf(w.runId)).status).toBe('waiting')
      const e = await startTest(emitter.id, phone)
      expect(await runOf(e.runId)).toMatchObject({ status: 'completed', outcome: 'port:out' })
      expect((await stepsOf(e.runId)).find(s => s.node_id === 'n')!.output).toMatchObject({ emitted: true, resumed: 1 })
      expect(await runOf(w.runId)).toMatchObject({ status: 'completed', outcome: 'port:event' })
      expect((await stepsOf(w.runId)).find(s => s.node_id === 'n' && s.status === 'ok')!.output).toMatchObject({ reason: 'resolved', name })
      expect(c.id).toBeTruthy()
    }, 60_000)
  })

  describe('http.request', () => {
    it('reaches a public address once and refuses private ones before connecting', async () => {
      const before = h.httpRequests
      const phone = nextPhone()
      await leadContact(phone)
      const ok = await publish('http public', graphOf('http.request', { url: 'https://hooks.example.com/run', method: 'POST' }))
      const first = await startTest(ok.id, phone)
      expect(await runOf(first.runId)).toMatchObject({ status: 'completed', outcome: 'port:ok' })
      expect(h.httpRequests).toBe(before + 1)

      for (const url of ['https://169.254.169.254/latest/meta-data/', 'https://127.0.0.1:8080/admin', 'https://10.0.0.5/']) {
        const p = nextPhone()
        await leadContact(p)
        const bad = await publish(`http ${url.slice(8, 20)}`, graphOf('http.request', { url }))
        const r = await startTest(bad.id, p)
        expect(await runOf(r.runId)).toMatchObject({ status: 'completed', outcome: 'port:error' })
        expect((await stepsOf(r.runId)).find(s => s.node_id === 'n')!.output).toMatchObject({ ok: false, error: 'private_address' })
      }
      expect(h.httpRequests).toBe(before + 1)
    }, 60_000)
  })
})
